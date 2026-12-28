"""按实际改动选择快速验证。文件名仅用于匹配固定套件，不拼接 shell 命令。"""
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from plan import changes, kind, summary

# 相关用例覆盖常见改动。每个发布客户端还要跑基本的开书、解释与返回。
RULES = [
    (r"player|playback|recording|sound|audio|timeline", "sound", "player playback sounds recording"),
    (r"reader|reading|paper|sentence", "reader tap", "reader sentences reading"),
    (r"import|epub|open.file", "import", "importer import"),
    (r"shelf|bookcase|cover", "shelf", "shelf"),
    (r"speech|tts", "speech", "speech"),
    (r"settings|preferences|keys", "settings", "settings keys"),
    (r"align|lyrics", "align", "align lyrics"),
    (r"bookmark", "bookmark", "bookmark"),
    (r"favorites|vocabulary|collection", "favorites", "favorites vocabulary"),
    (r"lookup|word|dictionary", "lookup word", "lookup words"),
    (r"analysis|explain|grammar", "analysis explain", "explain analysis"),
    (r"cloud|sync|account|server|transfer|auth", "sync", "tests/sync apps/server/src"),
    (r"jobs|queue|notification", "jobs", "jobs queue"),
    (r"pwa|swcore|manifest|updategate|platform/updates|reader/update/", "pwa", "pwa"),
    (r"packages/(shared|languages|locales)|/ui/|theme|/app/", "tap shelf", "packages/shared packages/languages"),
]

# 只匹配稳定的标题片段。标题变化时由 CI 自测提示维护选择规则。
CASES = {
    "reader": ["打开示例书，选择朗读", "收起解释以后"],
    "return": ["回来的还是那个书架"],
    "sound": ["跨章拖动", "录音和歌词一起选", "念到一半换一条"],
    "sync": ["一台上删收藏", "没登录时的收藏带进账号"],
    "align": ["只有录音，用 AI 对"],
    "import": ["在线预览线程故障", "词典损坏和线程关闭"],
    "tap": ["选了朗读且详解"],
    "shelf": ["滑动首尾循环", "原句预览不显示"],
    "speech": ["第一次问要不要花钱"],
    "favorites": ["手机收藏搜索", "句子和语法沿用"],
    "lookup": ["查到以后能收藏"],
    "word": ["收藏单词自动补充例句"],
    "analysis": ["点最后一个词"],
    "explain": ["没有密钥时轻点查词", "轻点换词只解释"],
    "bookmark": ["两条书签重排"],
    "jobs": ["导入在任务里看得到"],
}


def grep(flows):
    expressions = []
    for name in flows:
        titles = CASES.get(name, [])
        file = Path("tests/e2e/flows", name + ".spec.ts")
        if not file.is_file() or not all(t in file.read_text(encoding="utf8") for t in titles):
            raise ValueError(f"请更新快速用例选择规则 {file}")
        expr = re.escape(file.name)
        if titles:
            expr += ".*(" + "|".join(re.escape(t) for t in titles) + ")"
        expressions.append(expr)
    return "|".join(expressions)


def select(paths):
    if paths is None or any(kind(p) == "shared" for p in paths):
        return ["reader", "return", "sound", "sync"], [], True
    flows, units = {"reader", "return"}, set()
    desktop = False
    for p in paths:
        if kind(p) == "docs":
            continue
        # 桌面版在单独的 Windows 任务里检查，不带动网页的宽屏流程
        if kind(p) == "desktop" or p.startswith(("tests/windows/", "tests/desktop.config.")):
            continue
        lower = p.lower().replace("platform/desktop/", "platform/")
        desktop |= any(k in lower for k in ("desktop", "scroll", "rail"))
        for pattern, suites, tests in RULES:
            if re.search(pattern, lower):
                flows.update(suites.split())
                units.update(tests.split())
        if p.endswith((".test.ts", ".test.tsx")) and ".browser.test." not in p and Path(p).is_file():
            units.add(p)
        if p.startswith(("apps/web/src/", "packages/")) and p.endswith((".ts", ".tsx")):
            parent = str(Path(p).parent.as_posix())
            if len(parent.split("/")) >= 3:
                units.add(parent)
        if p.startswith("tests/e2e/flows/") and p.endswith(".spec.ts") and Path(p).is_file():
            flows.add(Path(p).name[:-8])
    return sorted(flows), sorted(units), desktop


def pnpm(*args):
    print("pnpm", *args, flush=True)
    subprocess.run([shutil.which("pnpm") or "pnpm", *args], check=True)


def main():
    paths = changes(os.getenv("BASE", ""), os.environ["GITHUB_SHA"])
    flows, units, desktop = select(paths)
    if sys.argv[1] == "unit":
        if paths is not None and not any(kind(p) == "shared" for p in paths):
            # 至少运行通用数据格式测试。直接相关的实现还通过 Vitest 的导入图补测。
            units = sorted(set(units) | {"packages/shared", "apps/server/src/config.test.ts"})
        summary("按变更路径和核心模块检查单元测试。" if units else "首次部署或共享改动，扩大到全部单元测试。")
        pnpm("exec", "vitest", "run", *units)
        related = [p for p in (paths or []) if p.startswith(("apps/web/src/", "apps/server/src/", "packages/"))
                   and p.endswith((".ts", ".tsx")) and kind(p) != "checks" and Path(p).is_file()]
        if units and 0 < len(related) <= 60:
            pnpm("exec", "vitest", "related", "--run", "--passWithNoTests", *related)
        return
    if sys.argv[1] == "browser":
        summary("快速操作测试选择 " + "、".join(flows) + ("，含桌面端。" if desktop else "，桌面全套留给全量测试。"))
        specific = [Path(p).name for p in paths or [] if p.startswith("tests/e2e/flows/")
                    and p.endswith(".spec.ts") and Path(p).is_file()]
        pattern = "|".join([grep(flows), *(re.escape(name) for name in specific)])
        print(f"快速流程 {pattern}", flush=True)
        subprocess.run(["node", "node_modules/@playwright/test/cli.js", "test", "--grep", pattern,
                        "--project=phone", "--project=ipad", "--workers=2"], cwd="tests", check=True)
        if desktop:
            pnpm("--filter", "@yuibook/tests", "exec", "playwright", "test", "--project=desktop", "--workers=2")
        return
    raise ValueError(sys.argv[1])


if __name__ == "__main__":
    main()
