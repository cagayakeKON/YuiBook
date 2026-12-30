import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const output = fileURLToPath(new URL('../../apps/desktop/output', import.meta.url))
const APP = { id: 'app.yuibook.desktop.test', name: 'YuiBook Test', folder: 'yuibook-test' }
export const TYPES = ['.epub', '.pdf', '.txt', '.mp3', '.m4a', '.m4b', '.lrc']

/** scripts/desktop-rehearse.mjs 做好的一个版本 */
export interface Built {
  versionName: string
  installer: string
  sizeBytes: number
  sha256: string
  asarSha256: string
}
export function builds(): { from: Built; to: Built; fileOf(b: Built): string; feedOf(b: Built): string } {
  const list = join(output, 'rehearsal/rehearsal.json')
  if (!existsSync(list)) throw new Error('先运行 pnpm desktop:rehearse 做两个版本的安装包')
  const [from, to] = JSON.parse(readFileSync(list, 'utf8')).versions as [Built, Built]
  const at = (b: Built, name: string) => join(output, `test-${b.versionName}`, name)
  return { from, to, fileOf: (b) => at(b, b.installer), feedOf: (b) => readFileSync(at(b, 'windows-update.json'), 'utf8') }
}

async function ask<T>(script: string, env: NodeJS.ProcessEnv = process.env): Promise<T> {
  const text = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;${script}`
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(text, 'utf16le').toString('base64')], { env, windowsHide: true })
  return JSON.parse(stdout.trim() || 'null') as T
}
/**
 * 安装会写当前用户的注册表。只有下面两种情况才肯装，不然会动到用户真的 Windows：
 * 用完就丢的机器（CI 写明 YUIBOOK_THROWAWAY_WINDOWS=1）；或者当前进程写注册表只有自己看得见。
 * 后一种的查法：写一个记号，再请 Windows 的管理服务去真的注册表里找，找不到才算。
 */
export async function isolation(): Promise<'machine' | 'process' | null> {
  if (process.env.YUIBOOK_THROWAWAY_WINDOWS === '1') return 'machine'
  const seen = await ask<{ marker: number; known: number }>(`
    $key='Software\\YuiBookIsolationCheck'
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $look={param($at) (Invoke-CimMethod -Namespace root/cimv2 -ClassName StdRegProv -MethodName EnumValues -Arguments @{hDefKey=[uint32]2147483651;sSubKeyName="$sid\\$at"}).ReturnValue}
    New-Item "HKCU:\\$key" -Force | Out-Null
    try { @{marker=(& $look $key);known=(& $look 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer')} | ConvertTo-Json -Compress } finally { Remove-Item "HKCU:\\$key" }`)
  return seen.known === 0 && seen.marker !== 0 ? 'process' : null
}

export interface Registry {
  /** 设置里“已安装的应用”那一条 */
  version: string | null
  uninstall: string | null
  /** 每种文件的“打开方式”里有哪些程序 */
  openWith: Record<string, string[]>
  /** 每种文件当前用户自己定的默认程序。安装前后要一样 */
  defaults: Record<string, string | null>
  /** 我们写的几处还在不在 */
  own: string[]
}
/** 一个临时的用户文件夹。开始菜单、程序和应用的资料全在里面 */
export class Home {
  readonly root = mkdtempSync(join(tmpdir(), 'yuibook-installed-'))
  readonly env = { USERPROFILE: this.root, APPDATA: join(this.root, 'AppData\\Roaming'), LOCALAPPDATA: join(this.root, 'AppData\\Local') }
  readonly folder = join(this.root, 'AppData\\Local\\Programs', APP.folder)
  readonly program = join(this.folder, `${APP.name}.exe`)
  readonly data = join(this.root, 'AppData\\Roaming', APP.name)
  readonly menu = join(this.root, 'AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs')
  constructor() {
    for (const path of [this.menu, join(this.root, 'AppData\\Local\\Programs'), join(this.root, 'Desktop')]) mkdirSync(path, { recursive: true })
  }
  /** 系统给安装程序的几个文件夹真的都在这里面，才往下走 */
  async check(): Promise<void> {
    const found = await ask<string[]>("ConvertTo-Json -Compress @('LocalApplicationData','ApplicationData','Programs','DesktopDirectory'|%{[Environment]::GetFolderPath($_)})", { ...process.env, ...this.env })
    if (found.length !== 4 || found.some((path) => !path.toLowerCase().startsWith(this.root.toLowerCase()))) throw new Error(`安装会写到别处：${found.join('；')}`)
  }
  private start(file: string, args: string[]): Promise<number | null> {
    return new Promise((done, fail) =>
      spawn(file, args, { env: { ...process.env, ...this.env }, stdio: 'ignore' })
        .once('error', fail)
        .once('close', done),
    )
  }
  install(file: string): Promise<number | null> {
    return this.start(file, ['/S'])
  }
  /** 装到一半停下，和断电差不多：旧的程序开始删了就结束。返回那时候程序还在不在 */
  async interrupt(file: string): Promise<boolean> {
    const child = spawn(file, ['/S'], { env: { ...process.env, ...this.env }, stdio: 'ignore' })
    const gone = new Promise((done) => child.once('close', done))
    for (const end = Date.now() + 60_000; existsSync(join(this.folder, 'resources/app.asar')) && child.exitCode === null; await new Promise((done) => setTimeout(done, 20))) if (Date.now() > end) break
    child.kill()
    await gone
    // 旧版的卸载程序是另一个进程，等它自己做完
    await new Promise((done) => setTimeout(done, 5000))
    return existsSync(this.program)
  }
  /** 和在设置里点卸载一样，读注册表里写的那一条。卸载程序会先把自己复制到别处再动手，所以要等文件夹没了 */
  async uninstall(): Promise<void> {
    const { uninstall } = await this.registry()
    const [, file, rest] = /^"([^"]+)"\s*(.*)$/.exec(uninstall ?? '') ?? []
    if (!file?.toLowerCase().startsWith(this.root.toLowerCase())) throw new Error(`没有装在测试的文件夹里：${uninstall}`)
    await this.start(file, [...(rest ?? '').split(' ').filter(Boolean), '/S'])
    for (const end = Date.now() + 60_000; existsSync(this.folder) || (await this.registry()).version; await new Promise((done) => setTimeout(done, 300))) if (Date.now() > end) throw new Error('没有卸载完')
  }
  registry(): Promise<Registry> {
    return ask<Registry>(`
      $n='${APP.name}';$id='${APP.id}'
      $app=Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall -ErrorAction SilentlyContinue|Get-ItemProperty|?{$_.DisplayName -eq $n}|select -First 1
      $with=@{};$own=@();$default=@{}
      foreach($e in '${TYPES.join("','")}'){
        $k=Get-Item "HKCU:\\Software\\Classes\\$e\\OpenWithProgids" -ErrorAction SilentlyContinue
        $with[$e]=@($k|%{$_.GetValueNames()})
        $d=Get-Item "HKCU:\\Software\\Classes\\$e" -ErrorAction SilentlyContinue
        $u=Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\$e\\UserChoice" -ErrorAction SilentlyContinue
        $default[$e]=[string]$(if($d){$d.GetValue('')})+'|'+[string]$u.ProgId
      }
      foreach($p in "Software\\Classes\\$id.book","Software\\Classes\\$id.sound","Software\\Classes\\Applications\\$n.exe","Software\\$id"){if(Test-Path "HKCU:\\$p"){$own+=$p}}
      if((Get-Item HKCU:\\Software\\RegisteredApplications -ErrorAction SilentlyContinue).GetValue($n)){$own+='RegisteredApplications'}
      @{version=$app.DisplayVersion;uninstall=$app.UninstallString;openWith=$with;defaults=$default;own=$own}|ConvertTo-Json -Compress -Depth 4`)
  }
  /** 从这个文件夹里运行的程序，不会碰到用户自己开着的 */
  running(): Promise<number[]> {
    return ask<number[] | null>(`$at=$env:YUIBOOK_AT;ConvertTo-Json -Compress @(Get-CimInstance Win32_Process|?{$_.ExecutablePath -and $_.ExecutablePath.StartsWith($at,'OrdinalIgnoreCase')}|%{[int]$_.ProcessId})`, { ...process.env, YUIBOOK_AT: this.root }).then((list) => list ?? [])
  }
  async stop(): Promise<void> {
    for (const pid of await this.running())
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        /* 已经走了 */
      }
  }
  async close(): Promise<void> {
    await this.stop()
    if ((await this.registry()).uninstall) await this.uninstall()
    rmSync(this.root, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 })
  }
  shortcuts(): string[] {
    return readdirSync(this.menu, { recursive: true }).map(String)
  }
}
