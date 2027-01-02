import { language } from '@yuibook/languages'
import { PART, partHashOf, type Word } from '@yuibook/shared'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Alerts } from '../app/Alerts.tsx'
import { Problem, reportRenderError } from '../app/Problem.tsx'
import { Providers } from '../app/Providers.tsx'
import { Files } from '../data/content/files.ts'
import { createContentStore } from '../data/content/index.ts'
import { cleanup, contentStore, explainTable, flushLastPages, keepLastPage, lastPageOf, ledger, type Sentence, soundTable } from '../data/index.ts'
import { createCloudTable } from '../data/sync/cloudTable.ts'
import { createFileSync } from '../data/sync/files.ts'
import { useCloud } from '../data/sync/index.ts'
import { diagnostics, report } from '../diagnostics.ts'
import { openSound } from '../engine/align/cut/index.ts'
import { queue } from '../engine/queue/index.ts'
import { connect } from '../engine/worker.ts'
import { SentenceText } from '../features/reader/Flow.tsx'
import { useBookImage } from '../features/reader/images.ts'
import { reader, useReader } from '../features/reader/store.ts'
import { CloudSettings } from '../features/settings/CloudSettings.tsx'
import { openSettings, SettingsDialog } from '../features/settings/index.ts'
import { StoredCard, StoredContent } from '../features/settings/StoredContent.tsx'
import { UsageSettings } from '../features/settings/UsageSettings.tsx'
import { useUsage } from '../features/settings/useUsage.ts'
import { startI18n } from '../i18n/index.ts'
import { createAudio } from '../platform/web/audio.ts'
import { audioResponse } from '../platform/web/swCore.ts'
import { ids } from '../testids.ts'
import { closeToast, Toaster, toast } from '../ui/Toast.tsx'
import { useWidth } from '../ui/useWidth.ts'
import { wavOf } from './narrate.ts'

export async function workerFailure() {
  const url = URL.createObjectURL(new Blob(['onmessage = () => { throw Error("unexpected") }'], { type: 'text/javascript' }))
  const worker = new Worker(url)
  worker.addEventListener('error', (event) => event.preventDefault())
  const tools = connect<{ run(): Promise<void> }>(worker, ['run'])
  const ask = () => tools.run().catch((error: Error) => error.message)
  try {
    const pending = await Promise.all([ask(), ask()])
    return [...pending, await ask()]
  } finally {
    tools.close()
    URL.revokeObjectURL(url)
  }
}

export async function roundTrip() {
  const store = createContentStore('browser-test')
  const path = 'books/a/audio/1.mp3'
  await store.putFile(path, new Blob([new Uint8Array([0, 29, 255])], { type: 'audio/mpeg' }))
  const data = await store.file(path)
  const url = await store.audioUrl({ id: 'a', sample: false }, 'audio/1.mp3')
  if (!data || !url) throw new Error('content.missing')
  try {
    const response = await fetch(url)
    await store.remove([path])
    return { type: data.type, bytes: [...new Uint8Array(await data.arrayBuffer())], readBack: [...new Uint8Array(await response.arrayBuffer())], removed: !(await store.has(path)) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function downloadedRecording() {
  const sw = navigator.serviceWorker
  await sw.register('/test-sw.js')
  await sw.ready
  if (!sw.controller) await new Promise((resolve) => sw.addEventListener('controllerchange', resolve, { once: true }))
  const name = 'browser-audio'
  const db = new Files(name, { fromServer: true })
  const table = createCloudTable('browser-audio-cloud')
  const path = 'books/a/audio/1.wav'
  const file = wavOf(new Float32Array(540 * 8000))
  const chunks = new Map<string, Uint8Array<ArrayBuffer>>()
  const parts: string[] = []
  for (let at = 0; at < file.size; at += PART) {
    const bytes = new Uint8Array(await file.slice(at, at + PART).arrayBuffer())
    const hash = await partHashOf(bytes)
    chunks.set(hash, bytes)
    parts.push(hash)
  }
  await table.putFiles([{ path, mine: 0, seq: 1, file: { type: file.type, size: file.size, parts } }])
  const unexpected = () => {
    throw new Error('unexpected')
  }
  const sync = createFileSync(
    db,
    table,
    {
      pull: unexpected,
      save: unexpected,
      drop: unexpected,
      putPart: unexpected,
      getPart: async (hash) => chunks.get(hash) ?? unexpected(),
    },
    {
      isLive: () => true,
      isUsed: () => true,
      keepsMine: unexpected,
      onArrive: () => undefined,
      onChange: () => undefined,
    },
  )
  await sync.need([path])
  db.close()
  const store = createContentStore(name)
  const data = await store.file(path)
  const url = await store.audioUrl({ id: 'a', sample: false }, 'audio/1.wav')
  if (!data || !url) throw new Error('content.missing')
  let streamed = false
  const audio = createAudio(
    () => data,
    async () => {
      streamed = true
      return '/test.wav'
    },
  )
  try {
    for (const [n, hash] of parts.entries()) {
      const bytes = new Uint8Array(await data.slice(n * PART, (n + 1) * PART).arrayBuffer())
      if ((await partHashOf(bytes)) !== hash) throw new Error('chunk mismatch')
    }
    // 媒体后端可能先请求全文，再自行跳转。对同一份下载数据明确请求并检查 WAV 文件头。
    const header = audioResponse(data, 'bytes=0-3')
    const probe = { status: header.status, range: header.headers.get('content-range'), cache: header.headers.get('cache-control'), bytes: await header.text() }
    await audio.play(url, 451, 1, { category: 'recording' })
    return { type: data.type, size: data.size, time: Math.floor(audio.time()), streamed, probe }
  } finally {
    audio.pause()
    URL.revokeObjectURL(url)
  }
}

/** 备好录音，再听三次。每次记下试了几个地址 */
export async function replayedRecording() {
  const sw = navigator.serviceWorker
  await sw.register('/test-sw.js')
  await sw.ready
  if (!sw.controller) await new Promise((resolve) => sw.addEventListener('controllerchange', resolve, { once: true }))
  const data = new Blob([await (await fetch('/test.wav')).arrayBuffer()], { type: 'audio/wav' })
  const url = URL.createObjectURL(data)
  const Native = window.Audio
  let media: HTMLAudioElement | undefined
  let tried = 0
  window.Audio = class extends Native {
    constructor() {
      super()
      media = this
    }
    override play() {
      tried++
      return super.play()
    }
  }
  const audio = createAudio(
    () => data,
    async () => '/test.wav',
  )
  try {
    audio.prepare?.(url)
    const deadline = performance.now() + 15000
    while (!media?.readyState && performance.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20))
    const plays: { tried: number; at: number; ms: number }[] = []
    for (const from of [451, 451, 100]) {
      tried = 0
      const asked = performance.now()
      await audio.play(url, from, 1, { category: 'recording' })
      plays.push({ tried, at: Math.floor(audio.time()), ms: Math.round(performance.now() - asked) })
      audio.pause()
    }
    return plays
  } finally {
    window.Audio = Native
    audio.pause()
    URL.revokeObjectURL(url)
  }
}

/** 整份录音放不了，从本机切小段放。从一段的末尾放到下一段，记下每次看到的时间 */
export async function piecedRecording() {
  const data = wavOf(new Float32Array(1500 * 3000), 3000)
  const url = URL.createObjectURL(data)
  const Native = window.Audio
  window.Audio = class extends Native {
    override play() {
      return this.src === url ? Promise.reject(new DOMException('test', 'NotSupportedError')) : super.play()
    }
  }
  let streamed = false
  const audio = createAudio(
    () => data,
    async () => {
      streamed = true
      return null
    },
    openSound,
  )
  const play = async (from: number) => {
    const asked = performance.now()
    await audio.play(url, from, 1, { category: 'recording' })
    return Math.round(performance.now() - asked)
  }
  try {
    const first = await play(600)
    const near = await play(1198.5)
    const seen: { time: number; at: number }[] = []
    const until = performance.now() + 15000
    while (audio.time() < 1201.5 && performance.now() < until) {
      seen.push({ time: audio.time(), at: performance.now() })
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const steps = seen.slice(1).map((s, i) => s.time - (seen[i]?.time ?? 0))
    const gap = Math.round((seen.at(-1)?.at ?? 0) - (seen[0]?.at ?? 0) - ((seen.at(-1)?.time ?? 0) - (seen[0]?.time ?? 0)) * 1000)
    const end = await play(1499.5)
    while (!audio.ended() && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 20))
    return { streamed, back: Math.min(...steps), reached: audio.time(), ended: audio.ended(), ms: { first, near, end, gap } }
  } finally {
    window.Audio = Native
    audio.pause()
    URL.revokeObjectURL(url)
  }
}

export async function mountAlert() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  createRoot(root).render(
    <Providers>
      <Alerts />
    </Providers>,
  )
  let attempts = 0
  report({
    area: 'storage',
    code: 'storage.write',
    level: 'critical',
    retry: async () => {
      await Promise.resolve()
      if (++attempts === 1) throw new Error('retry')
    },
  })
}

async function stored(target: 'summary' | 'list' | 'remove') {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  const row = { bookId: null, count: 1, bytes: 128, cost: 0.1 }
  let first = true
  const failOnce = async () => {
    if (!first) return [row]
    first = false
    throw new Error('private path')
  }
  explainTable.sizes = target === 'summary' ? failOnce : async () => [row]
  soundTable.sizes = target === 'list' ? failOnce : async () => []
  cleanup.preview = async () => ({ count: row.count, cost: row.cost, pictures: 0, stamp: 'same' })
  cleanup.clear = async () => {
    throw new Error('private path')
  }
  createRoot(root).render(
    <Providers>
      {target === 'summary' ? <StoredCard /> : <StoredContent />}
      <Alerts />
      <Toaster testId={ids.app.toast} />
    </Providers>,
  )
}
export const storedSummary = () => stored('summary')
export const storedList = () => stored('list')
export const storedRemove = () => stored('remove')
export const log = () => diagnostics.export()

function Usage() {
  const usage = useUsage()
  return <UsageSettings usage={usage} />
}

export async function mountUsage() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  let available = false
  ledger.watch = (_day, show, failed) => {
    queueMicrotask(() => (available ? show([]) : failed?.()))
    return () => {
      available = true
    }
  }
  createRoot(root).render(
    <Providers>
      <Usage />
    </Providers>,
  )
}

export async function mountUsageNotice() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  createRoot(root).render(
    <Providers>
      <Alerts />
      <Toaster testId={ids.app.toast} />
    </Providers>,
  )
  const warning = { area: 'usage', code: 'storage.usage', level: 'warning' } as const
  report({ ...warning, visible: true })
  report({ ...warning, recovering: true })
  report({
    ...warning,
    retry: async () => {
      report({ area: 'usage', level: 'info', code: 'storage.saved' })
    },
  })
}

export async function mountSpaceIssue() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  createRoot(root).render(
    <Providers>
      <Problem start space />
    </Providers>,
  )
}

function Broken(): never {
  throw new ReferenceError('private render detail')
}

export async function mountRenderFailure() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  const router = createMemoryRouter([{ path: '/', element: <Broken />, errorElement: <Problem /> }])
  createRoot(root).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} onError={reportRenderError} />
      </Providers>
    </StrictMode>,
  )
}

export async function mountCloud() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  createRoot(root).render(
    <Providers>
      <CloudSettings />
    </Providers>,
  )
}
export function refreshCloud() {
  useCloud.setState({ books: new Map() })
}

export async function mountSettings() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  createRoot(root).render(
    <Providers>
      <SettingsDialog />
    </Providers>,
  )
  openSettings()
}

export async function mountQueuedFailure() {
  await startI18n('zh-Hans')
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  toast('保留撤销', { label: '撤销', run: () => {} })
  createRoot(root).render(
    <Providers>
      <Alerts />
      <Toaster testId={ids.app.toast} />
    </Providers>,
  )
  report({ area: 'account', level: 'error', code: 'account.failed', message: '这次操作没有完成' })
}
export const finishToast = () => closeToast()

function Preview() {
  const url = useBookImage('sample', 'preview')
  return <span>{url}</span>
}
export function mountFailedImage() {
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  contentStore.imageUrl = async () => {
    throw new Error('private path')
  }

  createRoot(root).render(<Preview />)
}
export function hideBehindUndo() {
  toast('先撤销', { label: '撤销', run: () => {} })
}

export async function twoQuotaFailures() {
  const paid = Object.assign(new Error('storage.paid'), { name: 'QuotaExceededError' })
  diagnostics.report({ area: 'speech', code: 'storage.paid', level: 'critical' }, paid)
  queue.register('import', {
    lane: 'local',
    async open(job) {
      if (job.id === 'first') throw paid
      throw new DOMException('private path', 'QuotaExceededError')
    },
  })
  const add = (id: string) => queue.add({ id, kind: 'import', bookId: id, done: 0, total: 1 })
  const notices = () => diagnostics.notices.getState().map((n) => n.code)
  await add('first')
  const first = notices()
  await add('second')
  return [first, notices()]
}

export async function lastPageCoalesceInBrowser() {
  localStorage.clear()
  const sample = { look: 'r2/test', chapter: 'c001', first: 1, last: 5, page: 1, pages: 10, starts: [{ column: 0, top: 0 }] }
  let setCalls = 0
  const origSet = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, v) {
    setCalls++
    return origSet.call(this, k, v)
  }
  try {
    keepLastPage('b1', { ...sample, page: 1 })
    keepLastPage('b1', { ...sample, page: 2 })
    keepLastPage('b1', { ...sample, page: 3 })
    const beforeFlush = { calls: setCalls, memPage: lastPageOf('b1')?.page ?? null }
    flushLastPages()
    const afterFlush = { calls: setCalls, memPage: lastPageOf('b1')?.page ?? null }
    keepLastPage('b1', { ...sample, page: 4 })
    window.dispatchEvent(new Event('pagehide'))
    const afterPagehide = { calls: setCalls, memPage: lastPageOf('b1')?.page ?? null }
    return { beforeFlush, afterFlush, afterPagehide }
  } finally {
    Storage.prototype.setItem = origSet
  }
}

function WidthBox({ w, log }: { w: number; log: number[] }) {
  const [ref, width] = useWidth('browser-test-box')
  log.push(width)
  return (
    <div ref={ref} style={{ width: `${w}px`, height: '20px' }}>
      {width}
    </div>
  )
}

function WidthHarness({ log }: { log: number[] }) {
  const [w, setW] = useState(320)
  return (
    <>
      <button type="button" onClick={() => setW(480)}>
        resize
      </button>
      <WidthBox w={w} log={log} />
    </>
  )
}

export async function widthCacheAndResize() {
  const root = document.getElementById('root')
  if (!root) throw Error('root')
  const seen: number[] = []
  const app = createRoot(root)
  // WebKit 忙时第一帧可能晚于 80 毫秒。等观察结果，重挂载仍然只断言首帧。
  const waitForMeasurement = async (ready: () => boolean) => {
    const deadline = performance.now() + 3000
    while (!ready() && performance.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 16))
  }
  app.render(<WidthHarness log={seen} />)
  await waitForMeasurement(() => seen.at(-1) === 320)
  const firstMeasured = seen.at(-1) ?? 0
  root.querySelector('button')?.click()
  await waitForMeasurement(() => seen.at(-1) === 480)
  const resized = seen.at(-1) ?? 0
  app.unmount()
  const remountSeen: number[] = []
  const app2 = createRoot(root)
  app2.render(<WidthBox w={480} log={remountSeen} />)
  await waitForMeasurement(() => remountSeen.length > 0)
  app2.unmount()
  return { firstMeasured, resized, remountInitial: remountSeen[0] ?? 0 }
}

export function readerSessionIsolation() {
  reader.enter('c001-0100', 'book-a')
  const aSession = useReader.getState().session
  reader.confirm('book-a', aSession)
  const confirmedA = useReader.getState().confirmed
  reader.enter('c001-0100', 'book-b')
  reader.confirm('book-a', aSession)
  const afterStaleConfirm = { bookId: useReader.getState().bookId, confirmed: useReader.getState().confirmed }
  return { confirmedA, afterStaleConfirm }
}

/**
 * 段末几个字：重新切过词以后，每一行断在哪里要和原来一样。
 * 随机的句子、切法、注音和宽度，画两份来比：一份照原来的切法，一份是解释回来以后的。
 */
export async function recutLines() {
  const lang = language('ja')
  let seed = 7
  const under = (max: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return (seed >> 8) % max
  }
  const cutUp = (from: number, to: number) => {
    const out: [number, number][] = []
    for (let at = from; at < to; at = out.at(-1)?.[1] ?? to) out.push([at, Math.min(to, at + 1 + under(5))])
    return out
  }
  const LETTERS = [...'くちきかないもうあいつとてではがをにおいってちゃよ雪口利気']
  const wordOf = (at: [number, number]): Word => ({ at, lemma: '', pos: 'NOUN', meaning: '', note: '' })
  const pairs = Array.from({ length: 60 }, (_, n) => {
    const size = 6 + under(20)
    const body = Array.from({ length: size }, () => LETTERS[under(LETTERS.length)]).join('')
    const text = body + ['。', '……', '', '」'][under(4)]
    const cut = cutUp(0, size).map(wordOf)
    // 从中间某个词起，到后面某个词止，换一种切法
    const first = Math.max(0, cut.length - 1 - under(4))
    const last = Math.min(cut.length - 1, first + under(4))
    const span: [number, number] = [cut[first]?.at[0] ?? 0, cut[last]?.at[1] ?? size]
    const words = [...cut.slice(0, first), ...cutUp(...span).map(wordOf), ...cut.slice(last + 1)]
    const at = under(size - 2)
    const marks = under(3) ? [] : [{ at: [at, at + 2] as [number, number], type: 'ruby' as const, value: 'よみ' }]
    const same = { id: `c001-${n}`, index: n, text, marks, translation: '', structure: '', grammar: [], tokenHash: '' }
    return [
      { ...same, words: cut },
      { ...same, words, cut, recuts: [{ at: span, words: [] }] },
    ] as unknown as [Sentence, Sentence]
  })
  const SAVED: ReadonlySet<string> = new Set()
  const shown = (s: Sentence, measuring: boolean) => <SentenceText bookId="b" lang={lang} s={s} ruby on={false} open={false} located={false} word={null} until={null} noted={false} saved={SAVED} last measuring={measuring} />
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const style = { font: '20px/34px serif', textAlign: 'justify', lineBreak: 'strict', textIndent: '1em', margin: 0 } as const
  const widths = [64, 83, 101, 127, 149, 166, 188, 211, 240, 300]
  root.render(
    <Providers>
      <style>{'.tail{white-space:nowrap}.loose{white-space:normal}.onward::after{content:"\\2060"}rt{font-size:.42em}'}</style>
      {pairs.map((pair, n) =>
        pair.map((s, k) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 固定的两份
          <p key={`${n}-${k}`} data-pair={n} style={style}>
            {shown(s, n % 2 === 1)}
          </p>
        )),
      )}
    </Providers>,
  )
  await new Promise((resolve) => setTimeout(resolve, 100))
  /** 每一行的最后一个字后面加一道斜线 */
  const linesOf = (p: Element) => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('rt, rp') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
    const range = document.createRange()
    let out = ''
    let line: number | null = null
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      for (let i = 0; i < (node.textContent ?? '').length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const { bottom } = range.getBoundingClientRect()
        if (line !== null && bottom - line > 12) out += '/'
        line = bottom
        out += node.textContent?.[i]
      }
    return out
  }
  const different: string[] = []
  let wrapped = 0
  for (const width of widths) {
    host.style.width = `${width}px`
    for (let n = 0; n < pairs.length; n++) {
      const [before = '', after = ''] = [...host.querySelectorAll(`[data-pair="${n}"]`)].map(linesOf)
      if (before.includes('/')) wrapped++
      if (before !== after) different.push(`${width}: ${before} → ${after}`)
    }
  }
  const split = host.querySelectorAll('.loose').length
  root.unmount()
  host.remove()
  return { different, wrapped: wrapped > 300, split: split > 5 }
}
