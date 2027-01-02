"""只接受 Git 提交和固定规则作为输入。推送和夜间任务都以已发布记录为准。"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

# 首次接入前已发布的 1.0.8 对应于重写历史后的这个客户端版本。
INITIAL_CLIENT = "0d172f53346114e7bea7df9187778156de4b48dc"


def summary(line):
    print(line)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            print(line, file=out)


def run(*args, data=None):
    return subprocess.check_output(args, input=data, text=True, encoding="utf-8").strip()


def emit(**values):
    for key, value in values.items():
        if isinstance(value, bool):
            value = str(value).lower()
        if "\n" in str(value) or "\r" in str(value):
            raise ValueError(key)
        print(f"{key}={value}")
        if "GITHUB_OUTPUT" in os.environ:
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
                print(f"{key}={value}", file=out)


def api(path, body=None, method="POST"):
    url = 'repos/' + os.environ['GITHUB_REPOSITORY'] + '/' + path
    if body is None:
        return json.loads(run("gh", "api", url))
    return json.loads(run("gh", "api", url, "--method", method, "--input", "-", data=json.dumps(body)))


def latest(env):
    # 只有完整发布或完成测试时才写记录。中途退出或 API 调用失败不能算成功。
    for item in api(f"deployments?environment=yuibook-{env}&per_page=30"):
        if item["task"] != "yuibook-record":
            continue
        statuses = api(f'deployments/{item["id"]}/statuses?per_page=1')
        if statuses and statuses[0]["state"] == "success":
            payload = item["payload"]
            return json.loads(payload) if isinstance(payload, str) else payload
    return {}


def record(env, payload):
    deployment = api("deployments", {
        "ref": payload["sha"], "task": "yuibook-record", "payload": payload,
        "environment": "yuibook-" + env, "auto_merge": False,
        "required_contexts": [], "production_environment": env == "live",
    })
    api(f'deployments/{deployment["id"]}/statuses', {
        "state": "success", "auto_inactive": False,
        "log_url": f'https://github.com/{os.environ["GITHUB_REPOSITORY"]}/actions/runs/{os.environ["GITHUB_RUN_ID"]}',
    })


def commit(ref):
    return bool(re.fullmatch("[0-9a-f]{40}", ref)) and "0" * 40 != ref


def moved_references_only(path, before, after, moves):
    # 只替换文件开头说明中的旧路径，正文、配置和其余注释必须逐字节相同。
    pattern = rb"(?:#[^\n]*\n)+" if path == ".env.example" else rb"/\*\*.*?\*/"
    header = re.match(pattern, before, re.DOTALL)
    if not header:
        return False
    updated = header[0]
    for old, new in moves.items():
        updated = updated.replace(old.encode(), new.encode())
    return updated != header[0] and updated + before[header.end():] == after


def lock_without_desktop(text):
    """锁文件里桌面版以外的部分：别的项目用到的每个包和它的依赖。读不懂的写法直接报错，按共享改动处理。"""
    document = text.split("\n---\n")[-1]
    tool = text[:-len(document)]
    sections = {m[1]: m[2] for m in re.finditer(r"^(\w+):(.*?)(?=^\w|\Z)", document, re.M | re.S)}

    def entries(name):
        return {m[1].strip("'"): m[2] for m in re.finditer(r"^  (\S+):(.*?)(?=^  \S|\Z)", sections.pop(name), re.M | re.S)}

    importers, packages, snapshots = entries("importers"), entries("packages"), entries("snapshots")
    importers.pop("apps/desktop", None)
    waiting, reached = [], set()

    def follow(name, version):
        if version.startswith("link:"):
            return
        key = f"{name}@{version}" if f"{name}@{version}" in snapshots else version
        if key not in snapshots:
            raise ValueError("无法确认锁文件里的 " + name)
        if key not in reached:
            reached.add(key)
            waiting.append(key)

    for body in importers.values():
        for name, version in re.findall(r"^      (\S+):\n        specifier: .*\n        version: (\S+)$", body, re.M):
            follow(name.strip("'"), version.strip("'"))
    while waiting:
        # 依赖名后面一定跟着版本。peer 的名单以短横开头，不在此列
        for name, version in re.findall(r"^      (\S+): (\S+)$", snapshots[waiting.pop()], re.M):
            follow(name.strip("'"), version.strip("'"))
    named = {key.split("(")[0] for key in reached}
    return tool, sections, importers, {k: packages[k] for k in named}, {k: snapshots[k] for k in reached}


def desktop_lock_only(before, after):
    try:
        return lock_without_desktop(before.decode()) == lock_without_desktop(after.decode())
    except (KeyError, ValueError):
        return False


def changes(base, head):
    if not commit(head):
        raise ValueError("无效提交")
    if not commit(base) or subprocess.call(["git", "cat-file", "-e", base + "^{commit}"], stderr=subprocess.DEVNULL):
        return None
    data = subprocess.check_output(["git", "diff", "--no-renames", "--raw", "--no-abbrev", "-z", base, head, "--"])
    fields = data.split(b"\0")
    entries = {os.fsdecode(p): meta.split() for meta, p in zip(fields[::2], fields[1::2])}
    # 仅当同名文档在这次比较中确实从旧路径删除、在新路径新增时检查引用。
    docs = {p: meta[-1] for p, meta in entries.items() if re.fullmatch(r"document/[\w、./-]+\.md", p)}
    added = {Path(p).name: p for p, status in docs.items() if status == b"A"}
    moves = {p: added[Path(p).name] for p, status in docs.items() if status == b"D" and Path(p).name in added}
    if moves:
        for p, (old_mode, new_mode, old, new, status) in list(entries.items()):
            if status != b"M" or old_mode != b":100644" or new_mode != b"100644":
                continue
            if p == ".env.example" or p.endswith((".ts", ".tsx")):
                before = subprocess.check_output(["git", "cat-file", "blob", old.decode()])
                if b"document/" in before:
                    after = subprocess.check_output(["git", "cat-file", "blob", new.decode()])
                    if moved_references_only(p, before, after, moves):
                        del entries[p]
    # 只升级桌面版的依赖（比如 Electron）也会改到共用的锁文件，但网页、APK 和服务装的东西没有变。
    lock = entries.get("pnpm-lock.yaml")
    if lock and lock[4] == b"M" and lock[0] == b":100644" and lock[1] == b"100644":
        before, after = (subprocess.check_output(["git", "cat-file", "blob", blob.decode()]) for blob in lock[2:4])
        if desktop_lock_only(before, after):
            del entries["pnpm-lock.yaml"]
            entries["apps/desktop/package.json"] = lock
    return list(entries)


def kind(p):
    if p.startswith(("document/", "docs/", "prototype/")) or p in (
        "AGENTS.md", "README.md", "LICENSE", "LICENSE.md", "CONTRIBUTING.md", "CHANGELOG.md", ".gitignore",
    ) or (p.lower().endswith(".md") and ("/" not in p or Path(p).name.lower().startswith("readme"))):
        return "docs"
    if p.startswith(("tests/", ".github/", "scripts/ci/", "deploy/host/", "apps/server/src/testing/")) or re.search(r"\.test\.[cm]?[jt]sx?$", p) or p in (
        "biome.json", "vitest.config.ts", "scripts/check.mjs", "scripts/check.test.mjs",
        "scripts/imports.mjs", "scripts/e2e.mjs", "scripts/e2e-android.mjs",
    ) or "/src/test/" in p or "/src/androidTest/" in p:
        return "checks"
    if p.startswith("apps/server/"):
        return "server"
    # Windows 桌面版单独打包、单独发布，不带动网页、APK 和同步服务。
    if p.startswith(("apps/desktop/", "scripts/desktop")):
        return "desktop"
    if p.startswith(("apps/android/", "scripts/apk.mjs")):
        return "android"
    if p.startswith(("apps/web/", "packages/importer/", "packages/locales/", "packages/shared/src/desktop",
                     "scripts/dict.mjs", "deploy/Caddyfile")):
        return "web"
    return "shared"


def scope(paths):
    kinds = {"shared"} if paths is None else {kind(p) for p in paths}
    client = bool(kinds & {"web", "android", "shared"})
    server = bool(kinds & {"server", "shared"})
    return client, server, "release" if server or client else "checks" if kinds & {"checks", "desktop"} else "skip"


def windows(paths):
    """要不要在 Windows 上打开真的桌面版检查。共享代码的改动留给夜间全量。"""
    return any(kind(p) == "desktop" or p.startswith((
        "tests/windows/", "tests/desktop.config.", "tests/fakes/net.", "packages/shared/src/desktop",
        "apps/web/src/platform/desktop/", "apps/web/src/engine/native/", "apps/web/src/panels/",
        "apps/web/mini.html", "apps/web/quick.html", "scripts/ci/windows.", ".github/workflows/windows.",
    )) for p in paths)


def sensitive(paths):
    return paths is None or any(p.startswith((
        "apps/server/src/db/", "apps/server/src/auth/", "apps/server/src/sync/", "apps/server/src/config.",
        "apps/server/src/main.", "apps/server/src/app.", "apps/server/package.json", "packages/shared/",
        "deploy/", "compose.yaml", "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml",
    )) and kind(p) not in ("docs", "checks") and not p.startswith("packages/shared/src/desktop") for p in paths)


def version_tuple(value):
    if not re.fullmatch(r"(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}", value, re.ASCII):
        raise ValueError("版本必须是三个非负整数，例如 1.1.0")
    return tuple(map(int, value.split(".")))


def bump(previous, code, override=""):
    major, minor, patch = version_tuple(previous)
    result = override or f"{major}.{minor}.{patch + 1}"
    if version_tuple(result) <= (major, minor, patch) or not 0 < code < 2100000000:
        raise ValueError("发布版本和 Android versionCode 必须递增")
    return result, code + 1


def route():
    manual = os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    paths = changes(os.getenv("BEFORE", ""), os.environ["GITHUB_SHA"])
    mode = "release" if manual else scope(paths)[2]
    if mode == "release" and os.getenv("ENABLED") != "true":
        print("生产发布尚未启用，执行无凭据的检查。")
        mode = "checks"
    summary({"release": "按最近成功部署重新计算发布范围。",
             "checks": "仅检查，不签名、不部署、不递增版本。",
             "skip": "只有文档或说明变更，跳过安装、测试、构建与发布。"}[mode])
    files = paths or []
    emit(mode=mode, browser=any(p.startswith(("tests/e2e/", "tests/browser/", "tests/fakes/"))
                                or ".browser.test." in p for p in files),
         screens=any(p.startswith("tests/e2e/screens/") for p in files),
         servers=any(p.startswith(("tests/e2e/servers/", "tests/servers.config.")) for p in files),
         android=any(p.startswith(("tests/android/", "apps/android/")) for p in files), windows=windows(files))


def release():
    head = os.environ["GITHUB_SHA"]
    url = os.environ["SITE"]
    if not re.fullmatch(r"https://[a-z0-9.-]+", url) or not urlparse(url).hostname:
        raise ValueError("请设置 YUIBOOK_URL，例如 https://books.example.org")
    last = latest("live")
    base = last.get("sha", "")
    paths = changes(base, head)
    if base and paths is None:
        raise ValueError("已发布提交不在当前历史中，请先核对发布记录")
    if paths is not None and subprocess.call(["git", "merge-base", "--is-ancestor", base, head]):
        raise ValueError("旧任务或已分叉的历史，禁止覆盖线上版本")
    override = os.getenv("VERSION", "").strip()
    client, server, _ = scope(paths)
    # Windows 安装包只能跟着一次客户端发布走。只改了桌面版时不自动发，手动填写版本才发。
    client = client or bool(override) and any(kind(p) == "desktop" for p in paths)
    if not client and not server:
        summary("相较于线上版本没有产品变动，跳过发布。")
        emit(active=False)
        return
    trailer = run("git", "log", "-1", "--format=%(trailers:key=Release-Version,valueonly)", head)
    version, code = last.get("version", "1.0.8"), last.get("code", 9)
    if client:
        version, code = bump(version, code, override or trailer)
        tag = f"v{version}"
        tags = run("git", "tag", "--list", tag)
        if tags and run("git", "rev-parse", tag + "^{commit}") != head:
            raise ValueError(f"{tag} 已被其他提交使用，停止发布")
    previous = last.get("client", INITIAL_CLIENT)
    if not commit(previous):
        raise ValueError("旧客户端版本无效")
    reuse = client and paths is not None and not any(kind(p) in ("shared", "web") for p in paths)
    summary(f"对比 {base[:10] or '首次部署'}。网页与 APK {'一起发布 ' + version if client else '跳过'}，"
            f"同步服务{'先在隔离副本演练' if server else '不重启'}。")
    emit(active=True, client=client, server=server, review=server and sensitive(paths),
         previous=previous, web_run=last.get("web_run", "") if reuse else "",
         web_digest=last.get("web_digest", "") if reuse else "",
         base=base if paths is not None else "", version=version, code=code,
         client_sha=head if client else last["client"], server_sha=head if server else last["server"])


def remember():
    client = os.environ["CLIENT"] == "true"
    prior = {} if client else latest("live")
    record("live", dict(sha=os.environ["GITHUB_SHA"], client=os.environ["CLIENT_SHA"],
                        web_run=os.environ["GITHUB_RUN_ID"] if client else prior.get("web_run", ""),
                        web_digest=os.environ["WEB_DIGEST"] if client else prior.get("web_digest", ""),
                        server=os.environ["SERVER_SHA"], version=os.environ["VERSION"], code=int(os.environ["CODE"])))


def nightly():
    live = latest("live")
    manual = os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    sha = live.get("sha") or (os.environ["GITHUB_SHA"] if manual else "")
    if not sha or (not manual and latest("tested").get("sha") == sha):
        emit(active=False)
        return
    if not commit(sha):
        raise ValueError("无效发布记录")
    emit(active=True, sha=sha, version=live.get("version", "unreleased"), deployed=bool(live))


if __name__ == "__main__":
    {"route": route, "release": release, "remember": remember, "nightly": nightly}[sys.argv[1]]()
