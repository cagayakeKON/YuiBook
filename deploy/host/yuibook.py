#!/usr/bin/env python3
"""安装在试用服务器上的固定 SSH 命令。仅处理本项目，绝不执行 SSH 提供的 shell 字符串。"""
import contextlib
import hashlib
import json
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path("/opt/yuibook-trial/ci")
CONFIG = ROOT / "config"
PROJECT = "yuibook-trial"
WEB = "yuibook-trial-web"
CONFIRMED = ROOT / "confirmed"
MARKER = "yuibook-update.json"
SERVER = "server"
MAX_SIZE = 250 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def cmd(*args, output=False, quiet=False):
    """stdout 仅保留机器可读的最终状态，备份副本的输出留在服务器。"""
    result = subprocess.run(args, check=True, text=True, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE if output else (subprocess.DEVNULL if quiet else sys.stderr),
                            stderr=subprocess.DEVNULL if quiet else None)
    return result.stdout.strip() if output else None


def container(service):
    return PROJECT + "-" + service + "-1"


def image(service):
    return cmd("docker", "inspect", "-f", "{{.Image}}", container(service), output=True)


def volume():
    mounts = json.loads(cmd("docker", "inspect", "-f", "{{json .Mounts}}", container(SERVER), output=True))
    paths = [m["Source"] for m in mounts if m["Destination"] == "/data" and m.get("Name") == PROJECT + "_server-data"]
    require(len(paths) == 1 and (Path(paths[0]) / "yuibook.db").is_file(), "找不到原数据卷，禁止创建空库")
    return Path(paths[0])


def setup(previous):
    require(previous.resolve().parent == ROOT.parent and previous.name.startswith("release-"), "不是既有试用目录")
    volume()
    image(WEB)
    for name in (".env", "compose.yaml", "compose.trial.yaml", "deploy/Caddyfile.trial", "deploy/Dockerfile.trial"):
        require((previous / name).is_file(), "既有试用目录缺少 " + name)
    CONFIG.mkdir(mode=0o700, parents=True, exist_ok=False)
    (CONFIG / "deploy").mkdir()
    for file in (".env", "compose.yaml", "compose.trial.yaml", "deploy/Caddyfile.trial", "deploy/Dockerfile.trial"):
        shutil.copyfile(previous / file, CONFIG / file)
    # 管理员从审核过的仓库安装此文件，SSH 发布请求无权改变服务器构建指令。
    source = Path(__file__).resolve().parent.parent / "Dockerfile"
    (CONFIG / "deploy/Dockerfile").write_bytes(source.read_bytes().replace(b"\r\n", b"\n"))
    (CONFIG / ".env").chmod(0o600)
    compose("config", "--quiet")


def compose(*args, override=None):
    files = ["-f", CONFIG / "compose.yaml", "-f", CONFIG / "compose.trial.yaml"]
    if override:
        files.extend(["-f", override])
    cmd("docker", "compose", "--project-directory", CONFIG, "--env-file", CONFIG / ".env",
        "-p", PROJECT, *files, *args)


def switch(work, service, tag):
    override = work / (service + ".json")
    spec = {"image": tag}
    if service == WEB:
        spec["volumes"] = [f"{CONFIRMED}:/updates:ro"]
    override.write_text(json.dumps({"services": {service: spec}}))
    compose("up", "-d", "--no-build", "--pull", "never", "--no-deps", "--wait",
            "--wait-timeout", "120", service, override=override)


def unpack(stream, dest, checksum):
    total = 0
    digest = hashlib.sha256()
    with tempfile.TemporaryFile(dir=dest) as f:
        while True:
            chunk = stream.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            require(total <= MAX_SIZE, "上传文件过大")
            digest.update(chunk)
            f.write(chunk)
        require(checksum == digest.hexdigest(), "上传文件校验失败")
        f.seek(0)
        with tarfile.open(fileobj=f, mode="r|gz") as archive:
            for entry in archive:
                parts = entry.name.split("/")
                require(entry.isfile() and entry.name.isascii() and not any(
                    x in ("", ".", "..") or x.startswith(".") for x in parts), "非法归档成员")
                require(parts[0] in ("web-dist", "server") or entry.name == "policy.caddy", "意外目录")
                total += entry.size
                require(0 <= entry.size and total <= MAX_SIZE, "展开后超过限制")
                target = dest.joinpath(*parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open("xb") as out:
                    shutil.copyfileobj(archive.extractfile(entry), out)
                target.chmod(0o644)


def signature(path):
    with contextlib.closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        require(db.execute("PRAGMA quick_check").fetchall() == [("ok",)], "备份校验失败")
        return (db.execute("pragma user_version").fetchone(),
                db.execute("select type,name,sql from sqlite_master order by type,name").fetchall())


def rehearse(candidate):
    with tempfile.TemporaryDirectory(dir=ROOT) as name:
        folder = Path(name)
        file = folder / "yuibook.db"
        original = volume() / "yuibook.db"
        with contextlib.closing(sqlite3.connect(original.as_uri() + "?mode=ro", uri=True)) as src:
            with contextlib.closing(sqlite3.connect(file)) as dst:
                src.backup(dst)
        before = signature(file)
        for item in (folder, *folder.iterdir()):
            os.chown(item, 1000, 1000)
        # 只挂载隔离的 SQLite 副本，禁网，使用临时配置。storage 会打开主库并运行认证表迁移。
        cmd("docker", "run", "--rm", "--network", "none", "--read-only", "--tmpfs", "/tmp",
            "--cap-drop=ALL", "--security-opt=no-new-privileges", "--user", "1000:1000",
            "-v", str(folder) + ":/data", "-e", "YUIBOOK_URL=https://isolated.invalid",
            "-e", "YUIBOOK_SECRET=" + secrets.token_hex(32), candidate, "node", "src/cli.ts", "storage", quiet=True)
        return signature(file) != before


def backup(sha):
    source = volume()
    folder = ROOT / "backups" / (sha[:12] + "-" + secrets.token_hex(5))
    folder.mkdir(parents=True, mode=0o700)
    # 先停写再复制。复制、校验或磁盘空间检查失败时调用方重新启动原容器。
    cmd("cp", "-a", "--reflink=auto", str(source) + "/.", folder / "data")
    signature(folder / "data" / "yuibook.db")
    (folder / "image").write_text(image(SERVER) + "\n")
    return folder


def marker_for(files, entry, version):
    sw = (files / "sw.js").read_bytes()
    build = re.search(rb'const MANIFEST = \{"version":"([a-f0-9]{12})"', sw)
    require(build and re.fullmatch(r"\d+\.\d+\.\d+", version), "网页版本标识不合法")
    return dict(webBuildId=build[1].decode(), webVersion=version, entry=entry,
                swSha256=hashlib.sha256(sw).hexdigest(),
                entrySha256=hashlib.sha256((files / entry[1:]).read_bytes()).hexdigest())


def write_marker(marker):
    CONFIRMED.mkdir(exist_ok=True)
    CONFIRMED.chmod(0o755)
    pending = CONFIRMED / "next"
    pending.write_text(json.dumps(marker))
    pending.chmod(0o644)
    pending.replace(CONFIRMED / MARKER)


def prepare_site(work, files, entry):
    path = files / MARKER
    require(path.stat().st_size <= 16384, "网页发布信息过大")
    candidate = json.loads(path.read_text())
    path.unlink()
    expected = marker_for(files, entry, candidate["webVersion"])
    require(all(candidate.get(k) == v for k, v in expected.items()), "网页资源摘要不匹配")
    # 仅保留上一版本自己的哈希资源，不逐代累积。
    own = sorted(p.name for p in (files / "assets").iterdir() if p.is_file())
    with tempfile.TemporaryDirectory(dir=work) as d:
        prior = Path(d)
        cmd("docker", "cp", container(WEB) + ":/srv/assets", prior)
        if not (CONFIRMED / MARKER).exists():
            for name in ("sw.js", "index.html"):
                cmd("docker", "cp", container(WEB) + ":/srv/" + name, prior)
            old = re.search(r'src="(/assets/index-[\w-]+\.js)"', (prior / "index.html").read_text())
            require(old, "无法识别原站版本")
            write_marker(marker_for(prior, old[1], "1.0.9"))
        current = json.loads((CONFIRMED / MARKER).read_text())
        assets = ROOT / (current["webBuildId"] + ".assets")
        keep = set(json.loads(assets.read_text())) if assets.exists() else None
        for p in (prior / "assets").iterdir():
            dest = files / "assets" / p.name
            if (keep is None or p.name in keep) and not dest.exists() and p.is_file() and not p.is_symlink():
                shutil.copy(p, dest)
    (ROOT / (expected["webBuildId"] + ".assets")).write_text(json.dumps(own))
    if current["webBuildId"] == expected["webBuildId"]:
        require(current["swSha256"] == expected["swSha256"] and current["entrySha256"] == expected["entrySha256"],
                "网页内容标识冲突")
        return current
    return {**expected, "notes": candidate["notes"]}


def confirm(work):
    stage = json.loads((work / "plan.json").read_text())
    require(stage.get("applied") and WEB in stage["images"] and
            image(WEB) == cmd("docker", "image", "inspect", "-f", "{{.Id}}", stage["images"][WEB], output=True),
            "仅允许确认已切换的当前站点")
    write_marker(stage["marker"])
    return stage["marker"]


def prepare(work, sha, checksum, policy_type):
    unpack(sys.stdin.buffer, work, checksum)
    stage = {"migration": False, "review": policy_type == "review", "images": {}, "before": {}}
    if (work / "web-dist").is_dir():
        files = work / "web-dist"
        policy = (work / "policy.caddy").read_text()
        require(re.fullmatch(r'header Content-Security-Policy "[^"\r\n{}]+"\n?', policy), "不合法的 CSP")
        entry = re.search(r'src="(/assets/index-[A-Za-z0-9_-]+\.js)"', (files / "index.html").read_text())
        require(entry, "网页缺少入口")
        stage["entry"] = entry[1]
        stage["marker"] = prepare_site(work, files, entry[1])
        stage["hashes"] = {p: hashlib.sha256((files / p[1:]).read_bytes()).hexdigest()
                           for p in (entry[1], "/sw.js")}
        # 只提供静态资源给固定的 Caddy 构建，不传入服务器环境文件。
        context = work / "site"
        context.mkdir()
        (context / "deploy").mkdir()
        shutil.move(files, context / "web-dist")
        shutil.move(work / "policy.caddy", context / "policy.caddy")
        caddy = (CONFIG / "deploy/Caddyfile.trial").read_text()
        require("handle {" in caddy, "请核对站点静态文件路由")
        route = "handle /yuibook-update.json {\n root * /updates\n header Cache-Control no-store\n file_server\n}\n"
        (context / "deploy/Caddyfile.trial").write_text(caddy.replace("handle {", route + "handle {", 1))
        for folder, _, _ in os.walk(context):
            os.chmod(folder, 0o755)
        tag = "yuibook-web:" + sha
        cmd("docker", "build", "-t", tag, "-f", CONFIG / "deploy/Dockerfile.trial", context)
        cmd("docker", "run", "--rm", "--network", "none", "--entrypoint", "caddy",
            tag, "validate", "--config", "/etc/caddy/Caddyfile")
        stage["images"][WEB] = tag
    if (work / "server").is_dir():
        source = work / "server"
        require((source / "deploy/Dockerfile").read_bytes() == (CONFIG / "deploy/Dockerfile").read_bytes(),
                "服务器 Dockerfile 变化，需管理员核对并更新受信任副本")
        for folder, _, _ in os.walk(source):
            os.chmod(folder, 0o755)
        tag = "yuibook-server:" + sha
        cmd("docker", "build", "--target", "server", "-t", tag, "-f", CONFIG / "deploy/Dockerfile", source)
        stage["migration"] = rehearse(tag)
        stage["images"][SERVER] = tag
    require(stage["images"], "发布包为空")
    for service in stage["images"]:
        stage["before"][service] = image(service)
    for directory in ("server", "site"):
        if (work / directory).is_dir():
            shutil.rmtree(work / directory)
    (work / "plan.json").write_text(json.dumps(stage))
    return {"migration": stage["migration"], **stage.get("marker", {})}


def rollback(work, stage, name):
    old = stage["before"][name]
    if image(name) != old:
        require(image(name) == cmd("docker", "image", "inspect", "-f", "{{.Id}}", stage["images"][name],
                                   output=True), "线上版本已变化，拒绝回退")
        tag = f"yuibook-rollback-{name}:{work.name}"
        cmd("docker", "tag", old, tag)
        switch(work, name, tag)


def revert(work, stage):
    if WEB in stage["images"]:
        rollback(work, stage, WEB)
    if SERVER in stage["images"] and not stage["migration"]:
        rollback(work, stage, SERVER)


def activate(work, sha, approved):
    stage = json.loads((work / "plan.json").read_text())
    require(approved or not (stage["migration"] or stage.get("review")), "需要先批准数据库或协议变更")
    for name, expected in stage["before"].items():
        require(image(name) == expected, "线上版本已变更，请重新预检")
        cmd("docker", "tag", expected, f"yuibook-rollback-{name}:{sha}")
    if SERVER in stage["images"]:
        volume()
        cmd("docker", "stop", "-t", "30", container(SERVER))
        try:
            backup(sha)
        except BaseException:
            cmd("docker", "start", container(SERVER))
            raise
        try:
            switch(work, SERVER, stage["images"][SERVER])
        except Exception:
            # 生产库可能已经升级，绝不把旧数据自动写回原卷。
            if not stage["migration"]:
                rollback(work, stage, SERVER)
                cmd("docker", "start", container(SERVER))
            raise
    if WEB in stage["images"]:
        try:
            switch(work, WEB, stage["images"][WEB])
        except Exception:
            revert(work, stage)
            raise
    stage["applied"] = True
    (work / "plan.json").write_text(json.dumps(stage))
    return {k: stage[k] for k in ("entry", "hashes") if k in stage}


def main():
    import fcntl
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, exist_ok=True)
    if len(sys.argv) == 3 and sys.argv[1] == "init" and "SSH_ORIGINAL_COMMAND" not in os.environ:
        setup(Path(sys.argv[2]))
        return
    action = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    require(re.fullmatch(r"(?:prepare [0-9a-f]{40} [0-9a-f]{64} (?:normal|review)|(?:apply|approved|rollback|confirm) [0-9a-f]{40})",
                         action), "仅允许 YuiBook 发布操作")
    operation, sha, *rest = action.split()
    # 两把密钥的权限由服务器 authorized_keys 固定，不能由 SSH 客户端指定。
    if sys.argv[1:] == ["--migration"]:
        require(operation in ("approved", "rollback", "confirm"), "审批密钥不能上传发布包")
    else:
        require(len(sys.argv) == 1 and operation != "approved", "普通部署密钥不能批准迁移")
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        work = ROOT / sha
        if operation == "prepare":
            with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
                candidate = Path(tmp) / "build"
                candidate.mkdir()
                result = prepare(candidate, sha, *rest)
                if work.exists():
                    shutil.move(work, Path(tmp) / "previous")
                candidate.rename(work)
        elif operation == "confirm":
            result = confirm(work)
        elif operation == "rollback":
            revert(work, json.loads((work / "plan.json").read_text()))
            result = {"rolled_back": True}
        else:
            result = activate(work, sha, operation == "approved")
        print(json.dumps(result))


if __name__ == "__main__":
    main()
