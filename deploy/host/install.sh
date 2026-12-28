#!/bin/sh
# 只供管理员首次安装，运行目录为 configure.ps1 建立的临时目录。
set -eu
umask 077
[ "$(id -u)" = 0 ]
base=/opt/yuibook-trial/ci
test ! -e "$base/yuibook.py" || { echo '发布程序已安装，请先核对现有配置。' >&2; exit 1; }
install -d -m 700 "$HOME/.ssh"
auth="$HOME/.ssh/authorized_keys"
touch "$auth"
chmod 600 "$auth"
for role in yuibook-deploy yuibook-migration; do
    sed -i 's/\r$//' "$role.pub"
    grep -Eq "^ssh-ed25519 [A-Za-z0-9+/=]+ $role$" "$role.pub"
    if grep -Fq "$(cut -d' ' -f2 "$role.pub")" "$auth"; then
        echo '已有该公钥，请核对限制。' >&2
        exit 1
    fi
done
python3 -I deploy/host/yuibook.py init "/opt/yuibook-trial/$1"
install -m 700 deploy/host/yuibook.py "$base/yuibook.py"
printf '\nrestrict,command="/usr/bin/python3 -I %s/yuibook.py" %s\n' "$base" "$(cat yuibook-deploy.pub)" >> "$auth"
printf 'restrict,command="/usr/bin/python3 -I %s/yuibook.py --migration" %s\n' "$base" "$(cat yuibook-migration.pub)" >> "$auth"
