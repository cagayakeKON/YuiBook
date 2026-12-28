#requires -Version 7.4
<#
在仓库根目录用 pwsh 运行。Check 只读本机文件和 GitHub 配置。
Server 安装固定的 SSH 命令。Secrets 上传到已限制 main 的 GitHub 环境。
脚本不打开 YUIBOOK_ENABLED 开关，也不部署软件。
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Check', 'Server', 'Secrets')][string]$Step,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9.-]+$')][string]$Server,
    [Parameter(Mandatory)][ValidatePattern('^https://[a-z0-9.-]+$')][string]$Site,
    [ValidatePattern('^release-[0-9a-f]{7,40}$')][string]$Previous,
    [string]$SigningDir = "$HOME/.android/yuibook"
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Repo = 'cagayakeKON/YuiBook'
$Target = "root@$Server"
$Keys = "$HOME/.ssh"
$Roles = @('yuibook-deploy', 'yuibook-migration')
$Store = Join-Path $SigningDir 'yuibook-release.p12'
$Credential = Join-Path $SigningDir 'release.credential.xml'
$Hosts = @(ssh-keygen -F $Server -f "$Keys/known_hosts" | Where-Object { $_ -and -not $_.StartsWith('#') })
if (!$Hosts.Count) { throw '请先通过可信渠道核对服务器 SSH 指纹。' }
foreach ($Path in @($Store, $Credential)) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "缺少 $Path" }
}
if ($Step -eq 'Server') {
    if (!$Previous) { throw 'Server 步骤必须指定 -Previous，例如 release-1234567。' }
    $Root = (Resolve-Path "$PSScriptRoot/../..").Path
    foreach ($Role in $Roles) {
        $Key = "$Keys/$Role"
        if (!(Test-Path -LiteralPath $Key)) {
            if (Test-Path -LiteralPath "$Key.pub") { throw "已有同名公钥，请核对 $Role" }
            ssh-keygen -q -t ed25519 -N '' -C $Role -f $Key
        }
        $Pub = (Get-Content -LiteralPath "$Key.pub" -Raw).Trim()
        $Identity = ((ssh-keygen -y -f $Key) -split ' ')[0..1] -join ' '
        if ($Pub -cne "$Identity $Role") {
            throw "请核对专用密钥 $Role"
        }
    }
    # 只传两个公钥、安装程序和构建指令。OpenSSH 直接从本地终端读取管理员口令。
    $Remote = 'set -eu; umask 077; tmp=$(mktemp -d); cd "$tmp"; tar -xf -; /bin/sh deploy/host/install.sh ' + $Previous
    tar -cf - -C $Root deploy/host/install.sh deploy/host/yuibook.py deploy/Dockerfile -C $Keys yuibook-deploy.pub yuibook-migration.pub |
        ssh -T -o StrictHostKeyChecking=yes $Target $Remote
    Write-Host '专用发布命令已安装，当前版本保持运行。'
    return
}

$Environments = (gh api "repos/$Repo/environments" | ConvertFrom-Json).environments
$Enabled = (gh variable list --repo $Repo --json name,value | ConvertFrom-Json) |
    Where-Object { $_.name -eq 'YUIBOOK_ENABLED' -and $_.value -eq 'true' }
if ($Step -eq 'Check') {
    Write-Host "本机已找到正式签名文件、凭据文件和已知主机记录。自动发布开关已打开 $([bool]$Enabled)"
    foreach ($Name in @('yuibook-sign') + $Roles) {
        Write-Host "$Name 环境存在 $($Environments.name -contains $Name)"
    }
    return
}
if ($Enabled) { throw '初始化前请先将 YUIBOOK_ENABLED 设为 false。' }
foreach ($Name in @('yuibook-sign') + $Roles) {
    $EnvInfo = $Environments | Where-Object { $_.name -eq $Name }
    if (!$EnvInfo.deployment_branch_policy.custom_branch_policies) { throw "请先限制 $Name 为 main 分支。" }
    $Policy = gh api "repos/$Repo/environments/$Name/deployment-branch-policies" | ConvertFrom-Json
    if ($Policy.total_count -ne 1 -or $Policy.branch_policies[0].name -cne 'main' -or $Policy.branch_policies[0].type -ne 'branch') {
        throw "$Name 只允许 main 分支，不能允许标签。"
    }
    if ($Name -eq 'yuibook-migration' -and !($EnvInfo.protection_rules | Where-Object { $_.type -eq 'required_reviewers' -and $_.reviewers.Count })) {
        throw '请为 yuibook-migration 指定审批人。'
    }
}
foreach ($Role in $Roles) {
    if (!(Test-Path -LiteralPath "$Keys/$Role")) { throw '请先完成 Server 步骤。' }
}
$Login = Import-Clixml -LiteralPath $Credential
if ($Login -isnot [pscredential]) { throw '本机凭据格式不符。' }
try {
    $Pass = $Login.GetNetworkCredential().Password
    $Cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
        $Store, $Pass, [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet)
    if (!$Cert.HasPrivateKey -or $Cert.GetCertHashString('SHA256') -ne '97f80f04f7be79b212b7cc33bd36efdd12246b53aa69f94f85117917765b24dd') {
        throw '正式签名指纹与 1.0.8 不符。'
    }
    [Convert]::ToBase64String([IO.File]::ReadAllBytes($Store)) | gh secret set ANDROID_KEYSTORE_BASE64 --env yuibook-sign --repo $Repo
    $Pass | gh secret set ANDROID_KEYSTORE_PASSWORD --env yuibook-sign --repo $Repo
} finally {
    if ($Cert) { $Cert.Dispose() }
    $Pass = $null
    $Login = $null
}
foreach ($Role in $Roles) {
    Get-Content -Raw -LiteralPath "$Keys/$Role" | gh secret set DEPLOY_SSH_KEY --env $Role --repo $Repo
    ($Hosts -join [char]10) | gh secret set DEPLOY_KNOWN_HOSTS --env $Role --repo $Repo
}
gh variable set DEPLOY_TARGET --repo $Repo --body $Target
gh variable set YUIBOOK_URL --repo $Repo --body $Site
Write-Host '凭据和地址已配置。请核对后手动开启 YUIBOOK_ENABLED。'
