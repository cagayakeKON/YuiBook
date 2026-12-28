"""客户端发布协调。只有经过 GitHub 环境保护的作业使用 SSH。"""
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

from plan import api, commit, emit, latest, remember, run


def digest(file):
    hasher = hashlib.sha256()
    with open(file, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def notes():
    if os.environ["VERSION"] == "1.0.10":
        return {"zh-Hans": "可在设置里检查更新。更新前会保存阅读位置和任务进度。",
                "en": "Check for updates in Settings. Reading and task progress is saved before switching."}
    return {"zh-Hans": "改进了阅读体验和稳定性。", "en": "Reading and stability improvements."}


def bundle():
    with tarfile.open("release.tgz", "w:gz", compresslevel=2) as archive:
        if os.environ["CLIENT"] == "true":
            with tarfile.open("web.tar.gz") as web:
                for entry in web:
                    if entry.isfile() and (entry.name.startswith("web-dist/") or entry.name == "policy.caddy"):
                        source = web.extractfile(entry)
                        if entry.name == "web-dist/yuibook-update.json":
                            marker = json.load(source)
                            marker.update(webVersion=os.environ["VERSION"], notes=notes())
                            source = io.BytesIO(json.dumps(marker).encode())
                            entry.size = len(source.getvalue())
                        archive.addfile(entry, source)
        if os.environ["SERVER"] == "true":
            paths = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "apps/server/package.json",
                     "apps/server/src", "packages/shared", "packages/languages", "deploy/Dockerfile"]
            for path in run("git", "ls-files", "--", *paths).splitlines():
                if ".test." not in path and "/testing/" not in path:
                    archive.add(path, "server/" + path, recursive=False)


def remote(action):
    sha, target = os.environ["GITHUB_SHA"], os.environ["TARGET"]
    if not commit(sha) or not re.fullmatch(r"[a-z_][a-z0-9_-]*@[a-zA-Z0-9.-]+", target):
        raise ValueError("检查 DEPLOY_TARGET，格式为 user@host")
    with tempfile.TemporaryDirectory() as d:
        key, hosts = Path(d, "key"), Path(d, "hosts")
        for f, var in [(key, "DEPLOY_KEY"), (hosts, "KNOWN_HOSTS")]:
            if not os.environ[var].strip():
                raise ValueError(f"未设置 {var}")
            f.write_text(os.environ[var].strip().replace("\r\n", "\n") + "\n")
            f.chmod(0o600)
        args = ["ssh", "-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oIdentitiesOnly=yes",
                "-oConnectTimeout=15", "-oServerAliveInterval=20", "-oForwardAgent=no",
                "-oUserKnownHostsFile=" + str(hosts), "-i", str(key), target, action, sha]
        if action == "prepare":
            args.extend([digest("release.tgz"), "review" if os.environ["REVIEW"] == "true" else "normal"])
        with open("release.tgz" if action == "prepare" else os.devnull, "rb") as stdin:
            response = subprocess.check_output(args, stdin=stdin, timeout=1500)
        return json.loads(response)


def probe(site, result):
    def get(path):
        return subprocess.check_output(["curl", "-fsS", "--compressed", "--max-time", "20",
                                        "-H", "Origin: https://localhost", site + path])
    for attempt in range(6):
        try:
            health, info = json.loads(get("/api/health")), json.loads(get("/api/server"))
            if not (health.get("ok") and info.get("trusted") and info.get("url") == site
                    and info.get("app") == "yuibook" and info.get("protocols")):
                raise ValueError("同步服务配置或 APK 跨域校验失败")
            if "entry" in result:
                # 公网代理可能给 HTML 注入统计脚本，只对静态资源做逐字节验证。
                if result["entry"].encode() not in get("/"):
                    raise ValueError("入口尚未切换")
                for path, expected in result["hashes"].items():
                    if not re.fullmatch(r"/(sw\.js|assets/[\w.-]+\.js)", path):
                        raise ValueError("意外的资源路径")
                    if hashlib.sha256(get(path)).hexdigest() != expected:
                        raise ValueError(f"资源不匹配 {path}")
            if "marker" in result and json.loads(get("/yuibook-update.json")) != result["marker"]:
                raise ValueError("站点尚未确认网页版本，请重试同一发布")
            return
        except (ValueError, subprocess.CalledProcessError):
            if attempt == 5:
                raise
            time.sleep(5)


def release_for(tag):
    # 列表包含有写权限的令牌可见的草稿，不能将网络失败当作“可以创建”。
    releases = json.loads(run("gh", "api", "--paginate", "--slurp",
                              f'repos/{os.environ["GITHUB_REPOSITORY"]}/releases?per_page=100'))
    matches = [r for page in releases for r in page if r["tag_name"] == tag]
    if len(matches) > 1:
        raise ValueError("重复的 Release，请人工核对")
    if not matches:
        return None
    release = matches[0]
    if release["target_commitish"] != os.environ["GITHUB_SHA"]:
        raise ValueError("同名版本的目标提交不同")
    if not release["draft"] and api("git/ref/tags/" + tag)["object"]["sha"] != os.environ["GITHUB_SHA"]:
        raise ValueError("同名标签的目标提交不同")
    return release


def wait_for_release(tag, *, expected=None, release_id=None):
    # 刚创建的草稿和刚上传的附件可能尚未出现在列表中。只重读，避免重复创建或覆盖。
    for delay in (0, 1, 2, 4, 8):
        if delay:
            time.sleep(delay)
        state = release_for(tag)
        if not state:
            continue
        if release_id is not None and state["id"] != release_id:
            raise ValueError("Release 已被替换，请人工核对")
        if expected is None:
            return state
        uploaded = {a["name"]: a.get("digest") for a in state["assets"] if a["state"] == "uploaded"}
        if all(uploaded.get(name) == checksum for name, checksum in expected.items()):
            return state
    raise RuntimeError(f"未能确认 {tag} 的 Release 或附件校验值，请先核对 GitHub")


def metadata(file):
    return dict(schemaVersion=1, versionCode=int(os.environ["CODE"]), versionName=os.environ["VERSION"],
                packageName="app.yuibook.reader", apkName=file, sizeBytes=Path(file).stat().st_size,
                sha256=digest(file), notes=notes(), webBuildId=os.environ["WEB_ID"], webVersion=os.environ["WEB_VERSION"])


def draft():
    v = os.environ["VERSION"]
    tag, file = "v" + v, f"YuiBook-{v}.apk"
    subprocess.run(["sha256sum", "-c", file + ".sha256"], check=True)
    Path("update.json").write_bytes(json.dumps(metadata(file), sort_keys=True).encode())
    files = (file, file + ".sha256", "update.json")
    old = release_for(tag)
    if not old:
        subprocess.run(["gh", "release", "create", tag, "--draft", "--target", os.environ["GITHUB_SHA"],
                        "--title", "YuiBook " + v, "--generate-notes"], check=True)
        old = wait_for_release(tag)
    if old["draft"]:
        subprocess.run(["gh", "release", "upload", tag, *files, "--clobber"], check=True)
    expected = {name: "sha256:" + digest(name) for name in files}
    return wait_for_release(tag, expected=expected, release_id=old["id"])


def publish():
    if latest("live").get("sha", "") != os.environ["BASE"]:
        raise RuntimeError("审批期间线上版本已变化，请重新执行快速发布")
    release = draft() if os.environ["CLIENT"] == "true" else None
    applied = remote("approved" if os.environ["REVIEW"] == "true" else "apply")
    try:
        probe(os.environ["SITE"], applied)
    except Exception:
        if not release or release["draft"]:
            remote("rollback")
        raise
    if release and release["draft"]:
        for _ in range(3):
            try:
                api(f'releases/{release["id"]}', {"draft": False, "make_latest": "true"}, "PATCH")
            except subprocess.CalledProcessError:
                time.sleep(3)
            # 结果不确定时禁止盲目回滚或重复创建。
            state = wait_for_release(release["tag_name"], release_id=release["id"])
            if not state["draft"]:
                break
            time.sleep(3)
        else:
            remote("rollback")
            raise RuntimeError("Release 未公开，已请求回退网页")
    if release:
        confirmation = remote("confirm")
        if confirmation["webBuildId"] != os.environ["WEB_ID"]:
            raise RuntimeError("网页确认记录不一致，请重试当前发布")
        probe(os.environ["SITE"], {**applied, "marker": confirmation})
    remember()


if __name__ == "__main__":
    if sys.argv[1] == "prepare":
        status = remote("prepare")
        if os.environ["CLIENT"] == "true" and not status.get("webBuildId"):
            raise RuntimeError("请先由管理员更新受限部署命令")
        emit(review=status["migration"] or os.environ["REVIEW"] == "true",
             web_id=status.get("webBuildId", ""), web_version=status.get("webVersion", ""))
        print("隔离预检完成，数据库结构变化：", status["migration"])
    elif sys.argv[1] == "bundle":
        bundle()
    elif sys.argv[1] == "publish":
        publish()
    else:
        raise ValueError(sys.argv[1])
