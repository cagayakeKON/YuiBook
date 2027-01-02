"""Windows 安装包的核对和存放。和 APK、网页的发布分开：这里从不新建 Release，也不改哪一个是最新的。"""
import hashlib
import json
import os
import re
import ssl
import subprocess
import sys
from pathlib import Path

from deliver import digest, release_for, wait_for_release

APP = "app.yuibook.desktop"
FEED = "windows-update.json"
CERTIFICATE = Path(__file__).resolve().parents[2] / "apps/desktop/release.crt"


def thumbprint():
    """装好的应用只认这张证书签的更新，见 deploy/host/windows-signing.ps1。"""
    return hashlib.sha1(ssl.PEM_cert_to_DER_cert(CERTIFICATE.read_text())).hexdigest().upper()


def check(folder, version):
    """打包脚本写的说明要和实际文件一致，而且是签过名的正式版。返回要放上去的文件，更新说明在最后。"""
    folder = Path(folder)
    about = json.loads((folder / "build.json").read_text(encoding="utf-8"))
    feed = json.loads((folder / FEED).read_text(encoding="utf-8"))
    name = f"YuiBook-Setup-{version}.exe"
    installer = folder / name
    if about["channel"] != "release" or not about["signed"] or about["thumbprint"] != thumbprint():
        raise ValueError("只收用 release.crt 签名的正式版")
    if about["dirty"] or about["commit"] != os.environ["GITHUB_SHA"]:
        raise ValueError("安装包不是从这次提交做的")
    expected = dict(schemaVersion=1, appId=APP, versionName=version, installer=name,
                    sizeBytes=installer.stat().st_size, sha256=digest(installer))
    if {k: feed.get(k) for k in expected} != expected or set(feed) != {*expected, "notes"}:
        raise ValueError("更新说明和安装包对不上")
    checksum = folder / (name + ".sha256")
    checksum.write_bytes(f'{expected["sha256"]}  {name}\n'.encode())
    return [installer, checksum, folder / FEED]


def attach(folder, version):
    """放进同一版本、已经有 APK 三份附件的 Release。更新说明最后放，应用先看到它时安装包一定已经在了。"""
    if not re.fullmatch(r"\d+\.\d+\.\d+", version, re.ASCII):
        raise ValueError("版本必须是三个数字")
    files = check(folder, version)
    tag, apk = "v" + version, f"YuiBook-{version}.apk"
    release = release_for(tag)
    if not release:
        raise ValueError(f"还没有 {tag} 的 Release。Windows 版只能跟着客户端一起发布，不单独新建")
    present = {a["name"]: a.get("digest") for a in release["assets"] if a["state"] == "uploaded"}
    if not {apk, apk + ".sha256", "update.json"} <= set(present):
        raise ValueError("这个 Release 没有完整的 APK 附件，先完成客户端发布")
    for file in files:
        expected = "sha256:" + digest(file)
        if file.name in present:
            if present[file.name] != expected:
                raise ValueError(f"{file.name} 已经发布过，内容不同，请换一个版本号")
            continue
        subprocess.run(["gh", "release", "upload", tag, str(file)], check=True)
        wait_for_release(tag, expected={file.name: expected}, release_id=release["id"])


if __name__ == "__main__":
    if sys.argv[1] == "check":
        print("\n".join(f.name for f in check(sys.argv[2], os.environ["VERSION"])))
    elif sys.argv[1] == "attach":
        attach(sys.argv[2], os.environ["VERSION"])
    else:
        raise ValueError(sys.argv[1])
