import { createHash } from 'node:crypto'
import { closeSync, createReadStream, existsSync, fsyncSync, mkdirSync, openSync, rmSync, statfsSync, statSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { readJson, replace, writeWhole } from './disk.ts'
import type { DesktopUpdate } from './shared.ts'

const notes = z.record(z.string(), z.string().max(4000))
/** 发布时和安装包一起放上去的说明。和 Android 的 update.json 分开，互不影响 */
export const windowsRelease = z.strictObject({
  schemaVersion: z.literal(1),
  appId: z.string(),
  versionName: z.string().regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/),
  installer: z.string().regex(/^YuiBook-(?:Test-)?Setup-[\d.]+\.exe$/),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(1024 ** 3),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  notes: notes.default({}),
})
export type WindowsRelease = z.infer<typeof windowsRelease>
const memory = z.object({ release: windowsRelease.nullable().catch(null), checked: z.number().catch(0), retry: z.number().catch(0), pending: z.object({ from: z.string(), to: z.string() }).nullable().catch(null) })

export interface Signature {
  status: string
  thumbprint: string
  subject: string
}
/**
 * 两种签名算我们自己的，满足一种就行，以后换证书时中间那一版两种都认：
 * 自签的，证书就是打包时写进来的那一张；或者系统信任的证书，而且发布者的名字完全一样。
 * 自签的系统不信任，报 UnknownError。内容或签名被改过时报的是 HashMismatch 或 NotSigned，证书照样读得出来，所以不能只比指纹。
 */
export function trusted({ status, thumbprint, subject }: Signature, { publisher, pinned }: { publisher: string; pinned: string }): boolean {
  if (pinned && ['Valid', 'UnknownError', 'NotTrusted'].includes(status) && thumbprint.toLowerCase() === pinned.toLowerCase()) return true
  const name = /(?:^|,\s*)CN=(?:"([^"]+)"|([^,]+))/.exec(subject)
  return publisher !== '' && status === 'Valid' && (name?.[1] ?? name?.[2]?.trim()) === publisher
}
export function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

class Trouble extends Error {
  readonly stage: DesktopUpdate['stage']
  constructor(stage: DesktopUpdate['stage']) {
    super(stage)
    this.stage = stage
  }
}
interface Deps {
  version: string
  appId: string
  /** 空的就是这个包不检查更新 */
  feed: string
  trust: { publisher: string; pinned: string }
  folder(): string
  state: string
  fetch(url: string, init: RequestInit): Promise<Response>
  online(): boolean
  signature(path: string): Promise<Signature>
  /** 拉起安装程序。之后应用自己退出 */
  launch(path: string): Promise<void>
  hold(on: boolean): Promise<void>
  tell(state: DesktopUpdate): void
  every?: number
  free?(path: string): number
}

/** 只检查、下载和核对。装不装、什么时候装，由用户在应用里点 */
export function createUpdate({ version, appId, feed, trust, folder, state: path, fetch, online, signature, launch, hold, tell, every = 6 * 3600_000, free = (at) => statfsSync(at).bavail * statfsSync(at).bsize }: Deps) {
  let saved = memory.parse(readJson(path) ?? {})
  let stage: DesktopUpdate['stage'] = 'idle'
  let bytes = 0
  let loading: Promise<void> | null = null
  let prepared = ''
  const enabled = feed !== '' && (trust.publisher !== '' || trust.pinned !== '')
  const keep = (next: Partial<z.infer<typeof memory>>) => {
    saved = { ...saved, ...next }
    writeWhole(path, JSON.stringify(saved))
  }
  const newer = () => (saved.release && compare(saved.release.versionName, version) > 0 ? saved.release : null)
  const targetOf = (r: WindowsRelease) => `${r.versionName}-${r.sha256}`
  const file = (r: WindowsRelease) => join(folder(), `${targetOf(r)}.exe`)
  // 上次点了安装：版本变了就是成了，没变就是没有装成
  if (saved.pending) {
    stage = compare(version, saved.pending.to) >= 0 ? 'success' : 'cancelled'
    if (stage === 'success' && saved.release) rmSync(file(saved.release), { force: true })
    keep({ pending: null })
  } else if (!enabled) stage = 'unsupported'

  function state(): DesktopUpdate {
    const release = newer()
    return { stage: !enabled ? 'unsupported' : stage, current: version, ...(saved.release && { latest: release?.versionName ?? version }), ...(release && { target: targetOf(release), notes: release.notes, total: release.sizeBytes, bytes }) }
  }
  function show(next: DesktopUpdate['stage']) {
    stage = next
    tell(state())
    return state()
  }
  async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
    if (saved.retry > Date.now()) throw new Trouble('limited')
    let reply: Response
    try {
      reply = await fetch(url, { headers: { 'cache-control': 'no-cache', ...headers }, credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(30 * 60_000) })
    } catch {
      throw new Trouble(online() ? 'failed' : 'offline')
    }
    if (reply.status === 403 || reply.status === 429) {
      keep({ retry: Date.now() + Math.min(Math.max(Number(reply.headers.get('retry-after')) || 60, 1), 86_400) * 1000 })
      throw new Trouble('limited')
    }
    if (URL.canParse(reply.url) && new URL(reply.url).protocol !== 'https:') throw new Trouble('invalid')
    return reply
  }
  /** 没有 Windows 清单的发布，当作没有新版 */
  async function latest(): Promise<WindowsRelease | null> {
    const reply = await get(feed)
    if (reply.status === 404) return null
    if (!reply.ok) throw new Trouble('failed')
    const text = await reply.text()
    const read = windowsRelease.safeParse(text.length <= 65_536 ? parse(text) : null)
    if (!read.success || read.data.appId !== appId) throw new Trouble('invalid')
    return read.data
  }
  async function verify(at: string, release: WindowsRelease) {
    if (!existsSync(at) || statSync(at).size !== release.sizeBytes) throw new Trouble('invalid')
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(at)) hash.update(chunk as Buffer)
    if (hash.digest('hex') !== release.sha256) throw new Trouble('invalid')
    if (!trusted(await signature(at), trust)) throw new Trouble('invalid')
  }
  async function download(release: WindowsRelease) {
    const [target, part] = [file(release), `${file(release)}.part`]
    mkdirSync(folder(), { recursive: true })
    if (existsSync(target)) {
      show('verifying')
      try {
        await verify(target, release)
        bytes = release.sizeBytes
        return show('ready')
      } catch {
        rmSync(target, { force: true })
      }
    }
    if (free(folder()) < release.sizeBytes * 2) throw new Trouble('storage')
    bytes = existsSync(part) ? statSync(part).size : 0
    if (bytes >= release.sizeBytes) {
      rmSync(part, { force: true })
      bytes = 0
    }
    show('downloading')
    const reply = await get(new URL(release.installer, feed).href, bytes ? { range: `bytes=${bytes}-` } : {})
    if (!reply.ok || !reply.body) throw new Trouble('failed')
    if (reply.status !== 206) bytes = 0
    const out = openSync(part, bytes ? 'a' : 'w')
    let told = Date.now()
    try {
      for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) {
        for (let at = 0; at < chunk.byteLength; ) at += writeSync(out, chunk, at)
        bytes += chunk.byteLength
        if (bytes > release.sizeBytes) throw new Trouble('invalid')
        if (Date.now() - told > 300) {
          told = Date.now()
          tell(state())
        }
      }
      fsyncSync(out)
    } catch (error) {
      if (error instanceof Trouble) throw error
      throw new Trouble((error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'storage' : online() ? 'failed' : 'offline')
    } finally {
      closeSync(out)
      // 比清单说的还大，接着下载也不会对
      if (bytes > release.sizeBytes) rmSync(part, { force: true })
    }
    if (bytes !== release.sizeBytes) throw new Trouble('failed')
    show('verifying')
    try {
      await verify(part, release)
    } catch (error) {
      rmSync(part, { force: true })
      bytes = 0
      throw error
    }
    replace(part, target)
    return show('ready')
  }
  const fail = (error: unknown) => show(error instanceof Trouble ? error.stage : (error as NodeJS.ErrnoException)?.code === 'ENOSPC' ? 'storage' : 'failed')

  return {
    state,
    async check(manual: boolean): Promise<DesktopUpdate> {
      if (!enabled || loading || prepared) return state()
      if (!manual && Date.now() - saved.checked < every && stage !== 'idle') return state()
      try {
        const found = await latest()
        const old = saved.release
        // 清单换回旧的，或者还是这一版：不降级
        if (!found || compare(found.versionName, version) <= 0) {
          if (old) rmSync(file(old), { force: true })
          bytes = 0
          keep({ release: found, checked: Date.now() })
          return show('current')
        }
        if (old && targetOf(old) !== targetOf(found)) for (const one of [file(old), `${file(old)}.part`]) rmSync(one, { force: true })
        keep({ release: found, checked: Date.now() })
        loading = download(found)
          .catch(fail)
          .then(() => {
            loading = null
          })
        return state()
      } catch (error) {
        return fail(error)
      }
    },
    /** 点了安装：重新问一次清单，重新核对安装包，再停收新的付费请求 */
    async prepare(target: string): Promise<DesktopUpdate> {
      const release = newer()
      if (!enabled || !release || targetOf(release) !== target || loading) return show('blocked')
      try {
        const now = await latest()
        if (!now || targetOf(now) !== target) throw new Trouble('invalid')
        if (free(folder()) < release.sizeBytes * 3) throw new Trouble('storage')
        await verify(file(release), release)
      } catch (error) {
        if (error instanceof Trouble && error.stage === 'invalid') rmSync(file(release), { force: true })
        return fail(error)
      }
      await hold(true)
      prepared = target
      return show('ready')
    },
    async release(): Promise<void> {
      prepared = ''
      await hold(false)
    },
    /** 界面已经存好。到这一步还能退回来，安装程序起来以后才退出 */
    async install(target: string): Promise<DesktopUpdate> {
      const release = newer()
      if (!release || prepared !== target || targetOf(release) !== target) return show('blocked')
      try {
        // 准备好以后文件被换掉的，不运行
        await verify(file(release), release)
        keep({ pending: { from: version, to: release.versionName } })
        await launch(file(release))
        return show('installing')
      } catch (error) {
        keep({ pending: null })
        prepared = ''
        return fail(error)
      }
    },
    idle: () => loading ?? Promise.resolve(),
  }
}
export type Update = ReturnType<typeof createUpdate>

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
