"""用受控的套件名称和源码位置汇报失败，不把原始日志或用户输入复制到公开 Issue。"""
import hashlib
import json
import os
import re
import subprocess

from plan import api, record


def signature(job, step, locations):
    key = job + "\n" + step + "\n" + "\n".join(sorted(locations))
    return "<!-- yuibook-full-" + hashlib.sha256(key.encode()).hexdigest()[:20] + " -->"


def locations(log):
    pattern = r"(?<![\w.-])(?:[\w-]+/){0,5}[\w.-]+\.(?:spec\.ts|test\.tsx?|e2e\.mjs|test\.mjs):\d+"
    return sorted(set(re.findall(pattern, log.replace("\\", "/"))))[:12]


def notify(sha, version, jobs):
    repo = os.environ["GITHUB_REPOSITORY"]
    link = f'https://github.com/{repo}/actions/runs/{os.environ["GITHUB_RUN_ID"]}'
    issues = api("issues?state=open&creator=github-actions%5Bbot%5D&per_page=100")
    for job in jobs:
        failed = next((s["name"] for s in job["steps"] if s["conclusion"] == "failure"), "任务中断")
        # 步骤名可能由 Actions 从多行 shell 自动生成，只输出任务名和编号。
        name = re.sub(r"[^a-zA-Z0-9_.(), -]", "", job["name"])[:90]
        number = next((s["number"] for s in job["steps"] if s["name"] == failed), 0)
        step = f"步骤 {number}" if number else "任务中断"
        logs = subprocess.run(["gh", "api", f'repos/{repo}/actions/jobs/{job["id"]}/logs'],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        log = logs.stdout.decode("utf-8", errors="replace") if logs.returncode == 0 else ""
        refs = locations(log)
        reasons = [("snapshot|pixels.*different", "截图不匹配"), ("timeout|timed out", "等待超时"),
                   ("coverage.*threshold", "覆盖率不足"), ("assertionerror|expect\\(", "用例断言失败"),
                   ("could not resolve|econnreset|fetch failed", "依赖或网络错误")]
        reason = next((label for pattern, label in reasons if re.search(pattern, log, re.I)), "任务失败，详见日志")
        marker = signature(name, step + reason, refs)
        body = (f"{marker}\n版本 {version} · 提交 {sha[:10]} · {name} · {step} · {reason}\n\n"
                f'[查看失败日志]({job["html_url"]}) · [运行摘要及可用截图]({link}#artifacts)\n\n'
                + "\n".join(f"- {x}" for x in refs))
        issue = next((i for i in issues if marker in (i["body"] or "") and i["user"]["login"] == "github-actions[bot]"), None)
        if issue:
            api(f'issues/{issue["number"]}/comments', {"body": body})
        else:
            api("issues", {"title": f"全量测试失败 · {name} · {step}", "body": body})


def main():
    sha = os.environ["TESTED_SHA"]
    results = {k: v["result"] for k, v in json.loads(os.environ["RESULTS"]).items() if k != "plan"}
    passed = all(v == "success" for v in results.values())
    if not passed:
        run = os.environ["GITHUB_RUN_ID"]
        jobs = api(f"actions/runs/{run}/jobs?filter=latest&per_page=100")["jobs"]
        failures = [j for j in jobs if j["conclusion"] in ("failure", "timed_out")]
        if not failures:
            raise RuntimeError("尚未取得失败任务，不标记为完成")
        notify(sha, os.environ["VERSION"], failures)
    if os.environ["DEPLOYED"] == "true":
        record("tested", {"sha": sha, "results": results})
    if not passed:
        raise SystemExit("测试未通过，已通知。保留当前发布版本。")


if __name__ == "__main__":
    main()
