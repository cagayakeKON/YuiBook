import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import type { Signature } from './update.ts'

const SCRIPT = `$ErrorActionPreference='Stop'
$s=Get-AuthenticodeSignature -LiteralPath $env:YUIBOOK_FILE
[Console]::OutputEncoding=[Text.Encoding]::UTF8
@{status=[string]$s.Status;thumbprint=[string]$s.SignerCertificate.Thumbprint;subject=[string]$s.SignerCertificate.Subject}|ConvertTo-Json -Compress`

/** 问 Windows 这个安装包是谁签的。路径从环境变量传，不拼进命令 */
export const readSignature = (path: string): Promise<Signature> =>
  new Promise((resolve, reject) => {
    const root = process.env.SystemRoot ?? 'C:\\Windows'
    execFile(
      join(root, 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      // 从新版 PowerShell 里启动应用时，这个变量会让旧版找不到自带的模块
      { env: { SystemRoot: root, PSModulePath: '', YUIBOOK_FILE: path }, windowsHide: true, timeout: 60_000 },
      (error, out) => {
        if (error) return reject(error)
        try {
          resolve(JSON.parse(out) as Signature)
        } catch (e) {
          reject(e)
        }
      },
    )
  })

/** 安装程序自己运行，不跟着应用一起结束。装好以后它会重新打开应用 */
export const startInstaller = (path: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(path, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
