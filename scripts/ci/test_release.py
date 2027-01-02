"""隔离测试。所有 GitHub、Docker 与远程部署调用都由本地替身拦截。"""
import hashlib
import io
import json
import os
from pathlib import Path
import sqlite3
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, call, patch

import deliver
import plan
import quick
import report
import windows

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "deploy/host"))
import yuibook as host


HEAD = "a" * 40
BASE = "b" * 40
LAST = dict(sha=BASE, client=BASE, server=BASE, version="1.0.8", code=9, web_run="4123", web_digest="c" * 64)


class Routing(unittest.TestCase):
    def setUp(self):
        self.summary = patch.object(plan, "summary")
        self.summary.start()
        self.addCleanup(self.summary.stop)

    def test_production_requires_opt_in_and_docs_are_always_skipped(self):
        for enabled, paths, mode in (("true", ["document/部署.md"], "skip"),
                                     ("false", ["apps/web/index.html"], "checks"),
                                     ("true", ["apps/web/index.html"], "release")):
            with patch.dict(os.environ, {"GITHUB_EVENT_NAME": "push", "ENABLED": enabled, "GITHUB_SHA": HEAD}), \
                    patch.object(plan, "changes", return_value=paths), patch.object(plan, "emit") as emit:
                plan.route()
                self.assertEqual(emit.call_args.kwargs["mode"], mode)

    def test_paths(self):
        docs = ["document/方针.md", "README.md", "AGENTS.md", "prototype/src/page.html"]
        self.assertEqual(plan.scope(docs), (False, False, "skip"))
        self.assertEqual(plan.scope(docs + ["tests/e2e/flows/reader.spec.ts", "apps/web/src/app.test.ts"]),
                         (False, False, "checks"))
        self.assertEqual(plan.scope(docs + ["apps/web/src/style.css"]), (True, False, "release"))
        self.assertEqual(plan.scope(["apps/server/src/mcp/reading.ts"]), (False, True, "release"))
        self.assertEqual(plan.scope(["apps/android/android/app/build.gradle"]), (True, False, "release"))
        for paths in (None, ["pnpm-lock.yaml"], ["unknown"]):
            self.assertEqual(plan.scope(paths), (True, True, "release"))

    def test_desktop_only_never_reaches_production(self):
        shell = ["apps/desktop/src/main/update.ts", "apps/desktop/package.json", "apps/desktop/installer.nsh", "scripts/desktop.mjs",
                 "scripts/desktop-package.mjs", "tests/windows/start.spec.ts", "tests/desktop.config.ts"]
        self.assertEqual(plan.scope(shell), (False, False, "checks"))
        self.assertFalse(plan.sensitive(shell))
        self.assertTrue(all(plan.windows([p]) for p in shell))
        self.assertEqual(self.release(shell), {"active": False})
        # 手动填写版本时跟着客户端一起发，网页沿用上一次核验过的，不动服务器
        manual = self.release(shell, version="1.1.0")
        self.assertEqual((manual["client"], manual["server"], manual["version"], manual["web_run"]), (True, False, "1.1.0", "4123"))
        self.assertEqual(self.release(["tests/windows/start.spec.ts", "document/部署.md"], version="1.1.0"), {"active": False})
        # 桥接的约定只影响两端的客户端，服务器不用它
        self.assertEqual(plan.scope(["packages/shared/src/desktop.ts"]), (True, False, "release"))
        self.assertFalse(plan.sensitive(["packages/shared/src/desktop.ts"]))
        self.assertTrue(plan.sensitive(["packages/shared/src/server.ts"]))
        self.assertFalse(plan.windows(["apps/web/src/main.tsx", "document/部署.md"]))
        flows, units, wide = quick.select(shell)
        self.assertEqual((set(flows), units, wide), ({"reader", "return"}, [], False))
        self.assertFalse(quick.select(["apps/web/src/platform/desktop/bridge.ts"])[2])

    def test_lockfile_change_for_electron_only_stays_on_the_desktop(self):
        lock = """---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.30.1
        version: 12.30.1

---
lockfileVersion: '9.0'

importers:

  .: {}

  apps/desktop:
    devDependencies:
      electron:
        specifier: ^45.0.0
        version: 45.0.0(ms@2.0.0)

  apps/server:
    dependencies:
      '@hono/node':
        specifier: ^1.0.0
        version: 1.0.0(hono@4.0.0)
      '@yuibook/shared':
        specifier: workspace:*
        version: link:../../packages/shared

packages:

  '@hono/node@1.0.0':
    resolution: {integrity: sha512-node}

  electron@45.0.0:
    resolution: {integrity: sha512-electron}

  hono@4.0.0:
    resolution: {integrity: sha512-hono}

  ms@2.0.0:
    resolution: {integrity: sha512-ms}

snapshots:

  '@hono/node@1.0.0(hono@4.0.0)':
    dependencies:
      hono: 4.0.0
    transitivePeerDependencies:
      - supports-color

  electron@45.0.0(ms@2.0.0):
    dependencies:
      ms: 2.0.0

  hono@4.0.0: {}

  ms@2.0.0: {}
"""
        same = lambda after: plan.desktop_lock_only(lock.encode(), after.encode())
        self.assertTrue(same(lock.replace("45.0.0", "45.0.1").replace("sha512-electron", "sha512-other").replace("sha512-ms", "x")))
        for before, after in (("sha512-hono", "sha512-other"), ("hono@4.0.0", "hono@4.0.1"), ("12.30.1", "12.30.2"),
                              ("specifier: ^1.0.0", "specifier: ^1.1.0"), ("link:../../packages/shared", "0.0.1"), (lock, "broken")):
            self.assertFalse(same(lock.replace(before, after)), before)
        raw = f":100644 100644 {BASE} {HEAD} M\0pnpm-lock.yaml\0".encode()
        for after, expected in ((lock.replace("45.0.0", "45.0.1"), (False, False, "checks")),
                                (lock.replace("sha512-hono", "changed"), (True, True, "release"))):
            with patch.object(plan.subprocess, "call", return_value=0), \
                    patch.object(plan.subprocess, "check_output", side_effect=[raw, lock.encode(), after.encode()]):
                self.assertEqual(plan.scope(plan.changes(BASE, HEAD)), expected)

    def test_moving_docs_with_header_references_skips_only_the_reference_edits(self):
        source = "apps/web/src/example.ts"
        old, new = "document/部署.md", "document/06-测试与部署/部署.md"
        raw = b"".join(f":100644 100644 {BASE} {HEAD} {status}\0{path}\0".encode()
                       for status, path in [("D", old), ("A", new), ("M", source), ("M", ".env.example")])
        ts = f"/** 见 {old} */\nexport const value = 1".encode()
        env = f"# 见 {old}\nSITE=old".encode()
        for code, config, expected in [(b"", b"", (False, False, "skip")),
                                       (b"\nexport const b = 2", b"", (True, False, "release")),
                                       (b"", b"\nOTHER=1", (True, True, "release"))]:
            blobs = [raw, ts, ts.replace(old.encode(), new.encode()) + code,
                     env, env.replace(old.encode(), new.encode()) + config]
            with patch.object(plan.subprocess, "call", return_value=0), \
                    patch.object(plan.subprocess, "check_output", side_effect=blobs):
                self.assertEqual(plan.scope(plan.changes(BASE, HEAD)), expected)
        literal = f"export const url = '{old}'".encode()
        self.assertFalse(plan.moved_references_only(source, literal, literal.replace(old.encode(), new.encode()), {old: new}))

    def test_approval(self):
        for path in ("apps/server/src/db/index.ts", "apps/server/src/auth/index.ts",
                     "apps/server/src/sync/rows.ts", "packages/shared/src/server.ts", "pnpm-lock.yaml"):
            self.assertTrue(plan.sensitive([path]))
        self.assertFalse(plan.sensitive(["apps/server/src/mcp/tools.ts", "apps/server/src/auth/index.test.ts"]))

    def test_flow_titles_and_selection(self):
        flows, _, desktop = quick.select(["apps/web/src/features/player/PlayerBar.tsx"])
        self.assertEqual(set(flows), {"reader", "return", "sound"})
        self.assertFalse(desktop)
        self.assertTrue(quick.select(["apps/web/src/reader/DesktopRail.tsx"])[2])
        quick.grep(set(quick.CASES).union(*(s.split() for _, s, _ in quick.RULES)))

    def test_versions(self):
        self.assertEqual(plan.bump("1.0.8", 9), ("1.0.9", 10))
        self.assertEqual(plan.bump("1.0.9", 10), ("1.0.10", 11))
        self.assertEqual(plan.bump("1.0.9", 10, "2.0.0"), ("2.0.0", 11))
        for value in ("1.0.8", "1.0.7", "1.01.9", "v2", "1.1.0\nbad=true"):
            with self.assertRaises(ValueError):
                plan.bump("1.0.8", 9, value)

    def release(self, files, last=LAST, ancestor=True, tag="", version=""):
        with patch.dict(os.environ, {"SITE": "https://test.invalid", "GITHUB_SHA": HEAD, "VERSION": version}), \
                patch.object(plan, "changes", return_value=files) as changes, \
                patch.object(plan, "latest", return_value=last), patch.object(plan, "emit") as emit, \
                patch.object(plan.subprocess, "call", return_value=not ancestor), \
                patch.object(plan, "run", side_effect=["", tag, BASE]):
            plan.release()
            changes.assert_called_once_with(last.get("sha", ""), HEAD)
            return emit.call_args.kwargs

    def test_first_run_and_retry(self):
        result = self.release(None, last={})
        self.assertTrue(result["review"] and result["client"] and result["server"])
        self.assertEqual(result["version"], "1.0.9")
        self.assertEqual(self.release([], last=dict(LAST, sha=HEAD)), {"active": False})
        self.assertEqual(self.release(["document/部署.md"]), {"active": False})

    def test_server_only_keeps_client_and_native_reuses_web(self):
        result = self.release(["apps/server/src/mcp/tools.ts"])
        self.assertFalse(result["client"] or result["review"])
        self.assertEqual((result["client_sha"], result["server_sha"], result["code"]), (BASE, HEAD, 9))
        self.assertEqual(self.release(["apps/android/android/gradle.properties"])["web_run"], "4123")
        self.assertEqual(self.release(["apps/web/src/main.ts"])["web_run"], "")

    def test_old_commit_or_tag_conflict_blocks_deploy(self):
        with self.assertRaises(ValueError):
            self.release(["apps/web/index.html"], ancestor=False)
        with self.assertRaises(ValueError):
            self.release(["apps/web/index.html"], tag="v1.0.9")
        with self.assertRaises(ValueError):
            self.release(None)

    def test_nightly_latest_and_manual(self):
        for trigger, live, tested, active in (("schedule", {}, {}, False), ("schedule", LAST, LAST, False),
                                              ("schedule", LAST, {"sha": HEAD}, True),
                                              ("workflow_dispatch", LAST, LAST, True)):
            with patch.dict(os.environ, {"GITHUB_EVENT_NAME": trigger, "GITHUB_SHA": HEAD}), \
                    patch.object(plan, "latest", side_effect=[live, tested]), patch.object(plan, "emit") as emit:
                plan.nightly()
                self.assertEqual(emit.call_args.kwargs["active"], active)
                if active:
                    self.assertEqual(emit.call_args.kwargs["sha"], BASE)


class Deployment(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.stage = dict(images={host.SERVER: "new"}, before={host.SERVER: "old"}, migration=False)
        (self.work / "plan.json").write_text(json.dumps(self.stage))

    def test_marker_checks_entry_and_confirmed_image(self):
        site = self.work / "site"
        (site / "assets").mkdir(parents=True)
        (site / "assets/index.js").write_bytes(b"js")
        (site / "sw.js").write_bytes(b'const MANIFEST = {"version":"abcdef123456"}')
        marker = host.marker_for(site, "/assets/index.js", "1.0.10")
        self.assertEqual(marker["entrySha256"], hashlib.sha256(b"js").hexdigest())
        with patch.object(host, "CONFIRMED", self.work / "confirmed"), \
                patch.object(host, "image", return_value="active"), patch.object(host, "cmd", return_value="active"):
            old = dict(marker, webBuildId="old")
            host.write_marker(old)
            path = host.CONFIRMED / host.MARKER
            plan_file = self.work / "plan.json"
            stage = dict(marker=marker, images={host.WEB: "tag"})
            plan_file.write_text(json.dumps(stage))
            with self.assertRaises(ValueError):
                host.confirm(self.work)
            self.assertEqual(json.loads(path.read_text()), old)
            plan_file.write_text(json.dumps(dict(stage, applied=True)))
            host.confirm(self.work)
            self.assertEqual(json.loads(path.read_text()), marker)

    def test_apk_metadata_uses_actual_bytes(self):
        apk = self.work / "YuiBook-1.0.10.apk"
        apk.write_bytes(b"signed")
        with patch.dict(os.environ, CODE="11", VERSION="1.0.10", WEB_ID="123", WEB_VERSION="1.0.9"):
            meta = deliver.metadata(str(apk))
            self.assertEqual((meta["versionCode"], meta["sizeBytes"], meta["webVersion"]), (11, 6, "1.0.9"))
            self.assertEqual(meta["sha256"], hashlib.sha256(b"signed").hexdigest())

    def test_schema_vs_normal_writes(self):
        db = self.work / "test.db"
        with sqlite3.connect(db) as con:
            con.execute("create table notes(value)")
            before = host.signature(db)
            con.execute("insert into notes values (1)")
            con.commit()
            self.assertEqual(before, host.signature(db))
            con.execute("pragma user_version=2")
            self.assertNotEqual(before, host.signature(db))
        con.close()

    def test_approval_before_writes(self):
        (self.work / "plan.json").write_text(json.dumps(dict(self.stage, migration=True)))
        with patch.object(host, "cmd") as cmd, self.assertRaises(ValueError):
            host.activate(self.work, HEAD, False)
        cmd.assert_not_called()

    def test_protocol_change_also_requires_approval(self):
        (self.work / "plan.json").write_text(json.dumps(dict(self.stage, review=True)))
        with patch.object(host, "cmd") as cmd, self.assertRaises(ValueError):
            host.activate(self.work, HEAD, False)
        cmd.assert_not_called()

    def test_failed_backup_restarts_unchanged_service(self):
        with patch.object(host, "image", return_value="old"), patch.object(host, "volume"), \
                patch.object(host, "cmd") as cmd, patch.object(host, "backup", side_effect=OSError()), \
                patch.object(host, "switch") as switch, self.assertRaises(OSError):
            host.activate(self.work, HEAD, True)
        switch.assert_not_called()
        self.assertEqual(cmd.call_args, call("docker", "start", host.container(host.SERVER)))

    def test_archive_only_regular_paths(self):
        for path, kind, valid in (("server/../.env", tarfile.REGTYPE, False), ("web-dist/link", tarfile.SYMTYPE, False),
                                  ("server/link", tarfile.LNKTYPE, False), ("/data/other", tarfile.REGTYPE, False),
                                  ("web-dist/index.html", tarfile.REGTYPE, True)):
            buf = io.BytesIO()
            with tarfile.open(fileobj=buf, mode="w:gz") as archive:
                info = tarfile.TarInfo(path)
                info.type = kind
                archive.addfile(info)
            buf.seek(0)
            sha = hashlib.sha256(buf.getvalue()).hexdigest()
            if valid:
                host.unpack(buf, self.work, sha)
                self.assertTrue((self.work / path).is_file())
            else:
                with self.assertRaises(ValueError):
                    host.unpack(buf, self.work, sha)

    def test_delayed_draft_and_assets_do_not_repeat_writes(self):
        file = "YuiBook-1.0.9.apk"
        empty = dict(id=1, draft=True, assets=[])
        assets = [dict(name=n, digest="sha256:" + n, state="uploaded") for n in (file, file + ".sha256", "update.json")]
        ready = dict(empty, assets=assets)
        with patch.dict(os.environ, {"VERSION": "1.0.9", "GITHUB_SHA": HEAD}), \
                patch.object(deliver.subprocess, "run") as writes, patch.object(deliver.time, "sleep") as sleep, \
                patch.object(deliver, "digest", side_effect=lambda name: name), \
                patch.object(deliver, "metadata", return_value={}), patch.object(deliver.Path, "write_bytes"), \
                patch.object(deliver, "release_for", side_effect=[None, None, empty, dict(empty, assets=assets[:1]), ready]):
            self.assertEqual(deliver.draft(), ready)
        self.assertEqual([c.args[0][:3] for c in writes.call_args_list],
                         [["sha256sum", "-c", file + ".sha256"], ["gh", "release", "create"], ["gh", "release", "upload"]])
        self.assertEqual(sleep.call_args_list, [call(1), call(1)])

    def test_unconfirmed_or_replaced_release_stops_before_deploy(self):
        wrong = dict(id=1, assets=[dict(name="app.apk", state="uploaded", digest="sha256:wrong")])
        with patch.object(deliver.time, "sleep"), patch.object(deliver, "release_for", return_value=wrong):
            with self.assertRaises(RuntimeError):
                deliver.wait_for_release("v1.0.9", expected={"app.apk": "sha256:expected"}, release_id=1)
            with self.assertRaises(ValueError):
                deliver.wait_for_release("v1.0.9", release_id=2)

    def test_probe_failure_rolls_back_without_publishing(self):
        with patch.dict(os.environ, {"BASE": BASE, "CLIENT": "true", "REVIEW": "false", "SITE": "https://test.invalid"}), \
                patch.object(deliver, "latest", return_value=LAST), patch.object(deliver, "draft", return_value={"draft": True}), \
                patch.object(deliver, "probe", side_effect=ValueError()), patch.object(deliver, "remote") as remote, \
                patch.object(deliver, "api") as api, patch.object(deliver, "remember") as remember, self.assertRaises(ValueError):
            deliver.publish()
        self.assertEqual(remote.call_args_list, [call("apply"), call("rollback")])
        api.assert_not_called()
        remember.assert_not_called()

    def test_stale_after_approval(self):
        with patch.dict(os.environ, {"BASE": HEAD}), patch.object(deliver, "latest", return_value=LAST), \
                patch.object(deliver, "remote") as remote, self.assertRaises(RuntimeError):
            deliver.publish()
        remote.assert_not_called()

    def test_publish_timeout_checks_remote_before_retrying(self):
        draft = {"draft": True, "tag_name": "v1.0.9", "id": 1}
        with patch.dict(os.environ, {"BASE": BASE, "CLIENT": "true", "REVIEW": "true", "SITE": "https://test.invalid"}), \
                patch.object(deliver, "latest", return_value=LAST), patch.object(deliver, "draft", return_value=draft), \
                patch.object(deliver, "probe"), patch.object(deliver, "remote") as remote, patch.object(deliver.time, "sleep"), \
                patch.object(deliver, "api", side_effect=deliver.subprocess.CalledProcessError(1, "gh")) as api, \
                patch.object(deliver, "release_for", return_value={"draft": False, "id": 1}), patch.object(deliver, "remember") as remember:
            with patch.dict(os.environ, WEB_ID="build"):
                remote.return_value = {"webBuildId": "build"}
                deliver.publish()
        self.assertEqual(remote.call_args_list, [call("approved"), call("confirm")])
        api.assert_called_once()
        remember.assert_called_once()


class Windows(unittest.TestCase):
    """用假的安装包演练，不联系 GitHub。"""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        name = "YuiBook-Setup-1.0.11.exe"
        (self.work / name).write_bytes(b"signed installer")
        sha = hashlib.sha256(b"signed installer").hexdigest()
        self.about = dict(channel="release", signed=True, publisher="", thumbprint=windows.thumbprint(), dirty=False, commit=HEAD)
        self.feed = dict(schemaVersion=1, appId="app.yuibook.desktop", versionName="1.0.11", installer=name, sizeBytes=16, sha256=sha, notes={})
        self.write()
        env = patch.dict(os.environ, {"GITHUB_SHA": HEAD})
        env.start()
        self.addCleanup(env.stop)
        self.apk = [dict(name=n, state="uploaded", digest="sha256:" + n) for n in ("YuiBook-1.0.11.apk", "YuiBook-1.0.11.apk.sha256", "update.json")]

    def write(self):
        (self.work / "build.json").write_text(json.dumps(self.about))
        (self.work / "windows-update.json").write_text(json.dumps(self.feed))

    def test_only_signed_release_from_this_commit(self):
        self.assertEqual([f.name for f in windows.check(self.work, "1.0.11")],
                         ["YuiBook-Setup-1.0.11.exe", "YuiBook-Setup-1.0.11.exe.sha256", "windows-update.json"])
        for target, change in ((self.about, dict(channel="test")), (self.about, dict(signed=False)), (self.about, dict(thumbprint="")),
                               (self.about, dict(thumbprint="AB" * 20)), (self.about, dict(dirty=True)), (self.about, dict(commit=BASE)),
                               (self.feed, dict(sha256="0" * 64)), (self.feed, dict(sizeBytes=1)), (self.feed, dict(versionName="1.0.12")),
                               (self.feed, dict(extra=1))):
            kept = dict(target)
            target.update(change)
            self.write()
            with self.assertRaises(ValueError):
                windows.check(self.work, "1.0.11")
            target.clear()
            target.update(kept)
        self.write()

    def attach(self, release):
        with patch.object(windows, "release_for", return_value=release), patch.object(windows, "wait_for_release"), \
                patch.object(windows.subprocess, "run") as run:
            try:
                windows.attach(self.work, "1.0.11")
            finally:
                self.calls = [c.args[0] for c in run.call_args_list]

    def test_follows_the_client_release_and_never_makes_one(self):
        for release in (None, dict(id=1, draft=False, assets=[]), dict(id=1, draft=True, assets=self.apk[:2])):
            with self.assertRaises(ValueError):
                self.attach(release)
            self.assertEqual(self.calls, [])
        self.attach(dict(id=1, draft=False, assets=self.apk))
        self.assertEqual([c[:4] for c in self.calls], [["gh", "release", "upload", "v1.0.11"]] * 3)
        self.assertEqual([Path(c[4]).name for c in self.calls][-1], "windows-update.json")
        self.assertFalse(any("--clobber" in c or "update.json" == Path(c[-1]).name for c in self.calls))
        source = Path(windows.__file__).read_text(encoding="utf-8")
        for word in ("make_latest", "release\", \"create", "PATCH", "remember"):
            self.assertNotIn(word, source)

    def test_published_files_are_never_replaced(self):
        done = [dict(name=f.name, state="uploaded", digest="sha256:" + deliver.digest(f)) for f in windows.check(self.work, "1.0.11")]
        self.attach(dict(id=1, draft=False, assets=self.apk + done[:1]))
        self.assertEqual(len(self.calls), 2)
        with self.assertRaises(ValueError):
            self.attach(dict(id=1, draft=False, assets=self.apk + [dict(done[0], digest="sha256:other")]))
        self.assertEqual(self.calls, [])


class Notification(unittest.TestCase):
    def test_redacted_failure_updates_issue(self):
        job = dict(name="browser (ipad)", id=42, html_url="https://github.com/example", steps=[
            dict(name="command-with-secret", conclusion="failure", number=7)])
        logs = Mock(returncode=0, stdout=b"private sample timeout tests/reader.spec.ts:42")
        with patch.dict(os.environ, {"GITHUB_REPOSITORY": "u/r", "GITHUB_RUN_ID": "123"}), \
                patch.object(report.subprocess, "run", return_value=logs), patch.object(report, "api", return_value=[]) as api:
            report.notify(HEAD, "1.0.9", [job])
            body = api.call_args.args[1]["body"]
            self.assertNotIn("private", body)
            self.assertNotIn("secret", body)
            self.assertIn("reader.spec.ts:42", body)
            api.return_value = [{"body": body, "number": 10, "user": {"login": "github-actions[bot]"}}]
            report.notify(BASE, "2.0.0", [job])
            self.assertEqual(api.call_args.args[0], "issues/10/comments")


if __name__ == "__main__":
    unittest.main()
