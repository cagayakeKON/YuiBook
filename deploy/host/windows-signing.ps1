#requires -Version 7.4
<#
在仓库根目录用 pwsh 运行，管理 Windows 正式版的自签证书。
Create 在本机生成一次证书。私钥和口令留在 $Folder，公开的那一半写进 apps/desktop/release.crt，要提交。
Secrets 建好只允许 main 的 GitHub 环境，把私钥和口令放进去。
已经发布过以后不能换证书：装好的应用只认 release.crt 里的这一张，换了就收不到更新。
脚本不打开 YUIBOOK_WINDOWS_ENABLED 开关，也不发布。
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Create', 'Secrets')][string]$Step,
    [string]$Folder = "$HOME/.yuibook/windows"
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Repo = 'cagayakeKON/YuiBook'
$Name = 'yuibook-windows-sign'
$Store = Join-Path $Folder 'yuibook-windows.p12'
$Credential = Join-Path $Folder 'windows.credential.xml'
$Public = Join-Path $PSScriptRoot '../../apps/desktop/release.crt'

if ($Step -eq 'Create') {
    foreach ($Path in @($Store, $Credential, $Public)) {
        if (Test-Path -LiteralPath $Path) { throw "已经有 $Path，不覆盖。换证书会让装好的应用收不到更新。" }
    }
    New-Item -ItemType Directory -Force -Path $Folder | Out-Null
    $Key = [System.Security.Cryptography.RSA]::Create(3072)
    try {
        $Request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
            'CN=YuiBook', $Key, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $Usage = [System.Security.Cryptography.OidCollection]::new()
        [void]$Usage.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))
        $Request.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
        $Request.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('DigitalSignature', $true))
        $Request.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($Usage, $true))
        $Now = [DateTimeOffset]::UtcNow
        $Cert = $Request.CreateSelfSigned($Now.AddDays(-1), $Now.AddYears(20))
        $Pass = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
        # 旧的加密方式，signtool 和 electron-builder 都读得懂
        $Old = [System.Security.Cryptography.PbeParameters]::new('TripleDes3KeyPkcs12', 'SHA1', 100000)
        [IO.File]::WriteAllBytes($Store, $Cert.ExportPkcs12($Old, $Pass))
        [pscredential]::new('yuibook-windows', (ConvertTo-SecureString $Pass -AsPlainText -Force)) | Export-Clixml -LiteralPath $Credential
        [IO.File]::WriteAllText($Public, $Cert.ExportCertificatePem() + "`n")
        Write-Host "证书已生成，指纹 $($Cert.Thumbprint)，到 $($Cert.NotAfter.ToString('yyyy-MM-dd')) 为止。"
        Write-Host "私钥和口令在 $Folder。请另外备份，口令文件只有这个 Windows 用户打得开。"
    } finally {
        if ($Cert) { $Cert.Dispose() }
        $Key.Dispose()
        $Pass = $null
    }
    return
}

foreach ($Path in @($Store, $Credential, $Public)) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "缺少 $Path，请先完成 Create 步骤。" }
}
$Known = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path -LiteralPath $Public).Path).Thumbprint
$Login = Import-Clixml -LiteralPath $Credential
if ($Login -isnot [pscredential]) { throw '本机凭据格式不符。' }
try {
    $Pass = $Login.GetNetworkCredential().Password
    $Cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
        $Store, $Pass, [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet)
    if (!$Cert.HasPrivateKey -or $Cert.Thumbprint -cne $Known) { throw '私钥和 apps/desktop/release.crt 不是同一张证书。' }

    $Existing = (gh api "repos/$Repo/environments" | ConvertFrom-Json).environments | Where-Object { $_.name -eq $Name }
    if (!$Existing) {
        '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
            gh api --method PUT "repos/$Repo/environments/$Name" --input - | Out-Null
        gh api --method POST "repos/$Repo/environments/$Name/deployment-branch-policies" -f name=main -f type=branch | Out-Null
    }
    $Policy = gh api "repos/$Repo/environments/$Name/deployment-branch-policies" | ConvertFrom-Json
    if ($Policy.total_count -ne 1 -or $Policy.branch_policies[0].name -cne 'main' -or $Policy.branch_policies[0].type -ne 'branch') {
        throw "$Name 只允许 main 分支，不能允许标签。"
    }
    [Convert]::ToBase64String([IO.File]::ReadAllBytes($Store)) | gh secret set WINDOWS_CERTIFICATE_BASE64 --env $Name --repo $Repo
    $Pass | gh secret set WINDOWS_CERTIFICATE_PASSWORD --env $Name --repo $Repo
} finally {
    if ($Cert) { $Cert.Dispose() }
    $Pass = $null
    $Login = $null
}
Write-Host '签名凭据已放进 GitHub。核对后手动把 YUIBOOK_WINDOWS_ENABLED 设为 true。'
