import { askedPack, type HeardPack, heardPack, type TimingPack, timingPack } from '@yuibook/shared'
import { type Activity, type Book, cloud, contentStore, dataStore, getData, ledger, run, SPACE, type Spent, setAudio, timingOf } from '../../data/index.ts'
import { outlineOf } from '../../data/library.ts'
import { fallback } from '../../errors.ts'
import { hasNativeAiQueue, type NativeAiBatchItem, nativeAiQueue, soundWave, stayAwake } from '../../platform/index.ts'
import { type Recognized, recognize } from '../deepgram/index.ts'
import { costOf, modelFor } from '../models.ts'
import { bookTitleOf, digestStrings, handoffNativeAiBatch, type SerializableAlignItem, settleNativeAi } from '../native/index.ts'
import { type Answer, decide, type Question } from '../openrouter/decide.ts'
import { hasKey } from '../openrouter/index.ts'
import { isShared, type Preview, type Progress, queue, type Runner } from '../queue/index.ts'
import { paidWrites, readPaid, saveLocally } from '../save.ts'
import { type OnRetry, type RequestProgress, retrySchedule } from '../send.ts'
import { nearOf, nextChapter, orOffline } from '../text/importing.ts'
import { YES } from './ask.ts'
import { type Cutter, checkSound, openSound } from './cut/index.ts'
import type { Ear } from './ear.ts'
import { type Pause, pausesOf } from './pauses.ts'
import { estimated } from './recording.ts'

/** 要用到的东西。测试时换成假的 */
export interface Tools {
  openEar(): Ear & { close(): void }
  openSound(file: Blob): Promise<Cutter>
  checkSound(file: Blob): Promise<boolean>
  wave(sound: Blob): Promise<{ samples: Float32Array; rate: number } | null>
  recognize(sound: Blob, model: string, hearing: { code: string; tidy: boolean }, running: () => boolean, progress?: RequestProgress): Promise<Recognized[]>
  /** 填了决策模型的密钥没有。没有也能对齐，只是拿不准的几句没有时间 */
  canAsk(): Promise<boolean>
  decide(question: Question, running: () => boolean, onRetry?: OnRetry): Promise<Answer>
  /** 做的时候不让屏幕自己锁上。返回的函数取消 */
  stayAwake(): () => void
  /** 同时识别几段 */
  parallel: number
}
const touch = (): boolean => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
const REAL: Omit<Tools, 'openEar'> = {
  openSound,
  checkSound,
  wave: soundWave,
  recognize,
  canAsk: hasKey,
  decide,
  stayAwake,
  // 平板的内存和上传都慢一些
  get parallel() {
    return touch() ? 4 : 8
  },
}

export const alignJob = (bookId: string): string => `align/${bookId}`

/** 花了多少记进用量。记不下来也不要紧，不能因为它停下 */
const spent = (use: 'hear' | 'decide', bookId: string, what: Partial<Spent>, model = modelFor(use).id): void => void saveLocally('usage', () => ledger.add({ use, model, bookId }, { requests: 1, ...what }))
/** 识别这么多秒多少美元。不知道价格是 0 */
const hearPrice = (model: string, seconds: number): number => ((costOf('hear', model, null)?.dollars ?? 0) * seconds) / 3600

/** 每段多长。剩下的一点点并进最后一段 */
const SPAN = 300
const LEFTOVER = 60
/** 前后各多带几秒，切在字中间的那个词在隔壁是完整的 */
const EXTRA = 3
export function piecesOf(duration: number): { from: number; to: number }[] {
  const count = Math.max(1, Math.ceil((duration - LEFTOVER) / SPAN))
  return Array.from({ length: count }, (_, i) => ({ from: i * SPAN, to: i === count - 1 ? duration : (i + 1) * SPAN }))
}
/** 听了这么多段，一句都没有对上，多半不是这本书的录音。不再往下花钱 */
const HOPELESS = 8
/** 还没有对上以前，先只发这么几段 */
const CAREFUL = 3
/** 找停顿要把声音解开，很占内存，所以一次只解这么多秒 */
const WAVE = 60
const ASK_AT_ONCE = 8

const folderOf = (bookId: string, kind: 'heard' | 'asked', file: string) => `books/${bookId}/${kind}/${file.replace('audio/', '')}`
/** 后台线程直接读本机存的，所以正文、识别过的、问过的先从云端拿齐 */
const bringHeard = (bookId: string, file: string) => Promise.all([contentStore.bring(`books/${bookId}/text/`), ...(['heard', 'asked'] as const).map((kind) => contentStore.bring(`${folderOf(bookId, kind, file)}/`))])
const pathOf = (folder: string, index: number) => `${folder}/${String(index + 1).padStart(4, '0')}.json`

/** 能用 AI 对齐的：自己配的录音，时间还是估计的，书的语言也支持 */
export function alignable(book: Book): boolean {
  const { recording, lang } = book
  return !!recording && !!lang.hearing && recording.audio.file.startsWith('audio/') && timingOf(recording.audio) === 'estimate'
}

/** 识别这么多秒大约要多少美元，不到一美分的写一美分。不知道价格是 null */
export function hearCost(seconds: number): number | null {
  const price = costOf('hear', modelFor('hear').id, null)
  return price && Math.max(0.01, (seconds / 3600) * price.dollars)
}
export interface Plan {
  /** 为什么现在不能开始：书还在准备，录音还在云端，或者切不开这种录音 */
  problem: 'preparing' | 'cloud' | 'format' | null
  /** 还有几秒没有识别过 */
  seconds: number
  /** 大约多少美元。不知道价格是 null */
  dollars: number | null
  minutes: number
}
/** 开始以前先说清楚：要花多少、多久。识别过的不再算 */
export async function planAlign(book: Book, tools: Pick<Tools, 'checkSound' | 'parallel'> = REAL): Promise<Plan> {
  const audio = book.record.audio
  if (!audio) throw new Error('align.sound')
  const pieces = piecesOf(audio.duration)
  // 别的设备识别过的，不再花钱
  // 估价可以暂时按本机记录计算。开始付费前 openAlign 仍须先取齐缓存。
  await fallback(bringHeard(book.id, audio.file), undefined, { area: 'align', level: 'warning', code: 'storage.cache' })
  const [file, done] = await Promise.all([contentStore.file(`books/${book.id}/${audio.file}`), contentStore.list(`${folderOf(book.id, 'heard', audio.file)}/`)])
  const left = pieces.filter((_, i) => !done.includes(pathOf(folderOf(book.id, 'heard', audio.file), i)))
  const seconds = left.reduce((sum, p) => sum + p.to - p.from, 0)
  const readable = file !== null && (await tools.checkSound(file))
  return {
    problem: !file && cloud.has(`books/${book.id}/${audio.file}`) ? 'cloud' : !readable ? 'format' : book.chapters.every((c) => c.done) ? null : 'preparing',
    seconds,
    dollars: hearCost(seconds),
    // 一段识别大约 12 秒；再加上传，按每秒 1.5 MB 粗算
    minutes: Math.max(1, Math.ceil(((left.length * 12) / tools.parallel + ((file?.size ?? 0) * seconds) / audio.duration / 1.5e6) / 60)),
  }
}

/** 正在识别的。暂停时已经发出去的会做完、存好，接着做时等它就行，不会再发一次 */
const underway = new Map<string, Promise<HeardPack>>()
const writes = paidWrites('align')
/** 解声音一个一个来 */
let waving: Promise<unknown> = Promise.resolve()

async function pausesIn(cutter: Cutter, from: number, to: number, wave: Tools['wave']): Promise<Pause[]> {
  const out: Pause[] = []
  for (let at = from; at < to; at += WAVE) {
    const work = waving.then(async () => {
      const piece = await cutter.cut(at, Math.min(to, at + WAVE + 1))
      const found = await wave(piece.sound)
      return found ? pausesOf(found.samples, found.rate, piece.at) : []
    })
    // 只恢复后续切片的串行队列。本次失败仍由下面的 await work 交给调用者处理。
    waving = Promise.allSettled([work])
    for (const [a, b] of await work) {
      const last = out.at(-1)
      // 同一个停顿，在两小段里各有一半
      if (last && a <= last[1] + 0.02) last[1] = Math.max(last[1], b)
      else out.push([a, b])
    }
  }
  return out
}
function hearPiece(bookId: string, folder: string, index: number, { from, to }: { from: number; to: number }, cutter: Cutter, hearing: { code: string; tidy: boolean }, { recognize, wave }: Tools, running: () => boolean, notify: RequestProgress): Promise<HeardPack> {
  const path = pathOf(folder, index)
  const old = underway.get(path)
  if (old) return old
  const work = (async () => {
    const [a, b] = [Math.max(0, from - EXTRA), to + EXTRA]
    const model = modelFor('hear').id
    const { sound, at } = await cutter.cut(a, b)
    writes.check(folder)
    if (!running()) throw new Error('stopped')
    // 找不出停顿也能用，只是起点没有那么准
    const [words, pauses] = await Promise.all([
      recognize(sound, model, hearing, running, notify).then((found) => {
        spent('hear', bookId, { seconds: b - at, cost: hearPrice(model, b - at) }, model)
        return found
      }),
      fallback(pausesIn(cutter, a, b, wave), [], { area: 'align', code: 'ai.optional', level: 'warning' }),
    ])
    const round = (n: number) => Math.round((n + at) * 1000) / 1000
    const piece: HeardPack = { version: 1, from, to, model, words: words.map((w) => [w.word, round(w.from), round(w.to)]), pauses }
    await writes.save(folder, () => contentStore.put(path, piece))
    return piece
  })().finally(() => underway.delete(path))
  underway.set(path, work)
  return work
}

/** 知道了几句在第几秒，别的句子大约在哪里就能猜得更准 */
export function secondOf(sentence: number, before: readonly number[], duration: number, known: ReadonlyMap<number, number>): number {
  const at = (n: number) => before[n] ?? 0
  let [a, b]: [number, number][] = [
    [0, 0],
    [before.length - 1, duration],
  ]
  for (const [n, t] of known) {
    if (n <= sentence && n >= (a as [number, number])[0]) a = [n, t]
    if (n > sentence && n < (b as [number, number])[0]) b = [n, t]
  }
  const [[n0, t0], [n1, t1]] = [a as [number, number], b as [number, number]]
  return Math.max(0, Math.min(duration, t0 + ((t1 - t0) * (at(sentence) - at(n0))) / Math.max(0.001, at(n1) - at(n0))))
}

async function openAlign(bookId: string, tools: Tools, running: () => boolean, assist: boolean, alignAudioId?: string, manualResume?: boolean, preview?: Preview): Promise<Runner | null> {
  // 付费前确认本机写入。重试时即使内存里的录音已标为对齐，也要先核对落盘结果。
  await dataStore.confirmed()
  const book = getData().library.book(bookId)
  const audio = book?.recording?.audio
  const { hearing } = book?.lang ?? {}
  if (!book || !audio || !hearing || !alignable(book) || !book.chapters.every((c) => c.done)) return null
  if (alignAudioId && audio.id !== alignAudioId) return null
  const file = await contentStore.file(`books/${bookId}/${audio.file}`)
  if (!file) throw new Error(cloud.has(`books/${bookId}/${audio.file}`) ? 'align.cloud' : 'align.sound')
  await bringHeard(bookId, audio.file)
  const cutter = await tools.openSound(file)
  const { record, chapters } = book
  const pieces = piecesOf(audio.duration)
  const [heardAt, askedAt] = [folderOf(bookId, 'heard', audio.file), folderOf(bookId, 'asked', audio.file)]
  writes.check(heardAt)
  const content = () => getData().content.get(bookId)
  const outline = outlineOf(content() ?? { outline: null, text: [], explain: [], timing: {} }, book.lang)
  /** 每句前面一共要念几秒 */
  const before = [0]
  for (const n of outline.flatMap((c) => c.seconds)) before.push((before.at(-1) ?? 0) + n)

  const heard = pieces.map(() => false)
  const written = chapters.map((c) => c.count === 0)
  const ready = new Set<number>()
  const known = new Map<number, number>()
  const going = new Map<number, Promise<{ index: number; piece?: HeardPack; error?: unknown }>>()
  let found = false
  /** 有几句没有问成，是为什么 */
  let unasked: string | null = null
  const still = () => running() && getData().library.book(bookId)?.recording?.audio.id === audio.id
  const canSend = () => still() && !writes.blocked(heardAt)
  const packsNow = () => content()?.timing[audio.id] ?? []
  for (const p of packsNow()) if (p.by === 'align') written[chapters.findIndex((c) => c.id === p.chapter)] = true

  const sleep = tools.stayAwake()
  const ear = tools.openEar()
  const close = () => {
    ear.close()
    sleep()
  }
  const progress = (cost = 0): Progress => ({ done: heard.filter(Boolean).length + written.filter((w, i) => w && chapters[i]?.count).length, total: pieces.length + chapters.filter((c) => c.count).length, cost })

  // 识别和本机比对会交错。只按完成的段、写入的章计数，切片编号不是完成量。
  const requests = new Map<number, { state: Parameters<RequestProgress>[0]; retryAt?: number }>()
  let current: Activity = { stage: 'checking' }
  let received = 0
  const show = (activity = current) => {
    current = activity
    const { done, total } = progress()
    const heardHere = heard.filter(Boolean).length
    const alignment = { heard: Math.max(received, heardHere), pieces: pieces.length, written: done - heardHere, chapters: total - pieces.length }
    const active = [...requests.values()]
    const retryAt = active
      .map((r) => r.retryAt)
      .filter((t): t is number => !!t)
      .sort((a, b) => a - b)[0]
    const counts = active.length ? { sending: active.filter((r) => r.state === 'sending').length, waiting: active.filter((r) => r.state === 'waiting').length, retryAt } : {}
    preview?.({ done: alignment.heard + alignment.written, total, activity: { ...activity, ...counts, alignment } })
  }
  const place = async (index: number) => {
    show({ stage: 'match' })
    const { sure, points, chapters: whole } = await ear.place(index)
    if (sure) found = true
    for (const [n, t] of points) known.set(n, t)
    for (const c of whole) if (!written[c]) ready.add(c)
  }
  /** 先识别正在听的那一段，再往后，最后补前面的 */
  const fill = () => {
    const near = secondOf(chapters[nearOf(bookId)]?.from ?? 0, before, audio.duration, known)
    const at = Math.max(
      0,
      pieces.findIndex((p) => near < p.to),
    )
    while (going.size < (found ? tools.parallel : Math.min(CAREFUL, tools.parallel))) {
      const index = nextChapter(
        heard.map((h, i) => h || going.has(i)),
        at,
      )
      const piece = pieces[index]
      if (!piece) return
      show({ stage: 'cut', index: index + 1 })
      going.set(
        index,
        hearPiece(bookId, heardAt, index, piece, cutter, hearing, tools, canSend, (state, retryAt) => {
          requests.set(index, { state, retryAt })
          show(current.stage === 'cut' ? { stage: 'recognize' } : current)
        })
          .finally(() => {
            requests.delete(index)
            show()
          })
          .then(
            (done) => ({ index, piece: done }),
            (error) => ({ index, error }),
          ),
      )
    }
  }
  /** 问一章里没把握的几句。问过的存着，断了不用重问 */
  const askAll = async (asks: Awaited<ReturnType<Ear['chapter']>>['asks']): Promise<number> => {
    let cost = 0
    const onRetry = retrySchedule((retryAt) => show({ ...current, retryAt }))
    for (let i = 0; i < asks.length && still(); i += ASK_AT_ONCE) {
      writes.check(heardAt)
      const results = await Promise.allSettled(
        asks.slice(i, i + ASK_AT_ONCE).map(async ({ key, question }) => {
          const answer = await tools.decide(question, canSend, onRetry)
          const { choice: _, ...tokens } = answer
          spent('decide', bookId, tokens)
          cost += answer.cost
          const here = answer.choice === YES
          const pack = { version: 1, model: modelFor('decide').id, here }
          await writes.save(heardAt, () => contentStore.put(`${askedAt}/${key}.json`, pack))
          await ear.answer({ [key]: here })
        }),
      )
      for (const r of results) {
        if (r.status === 'fulfilled') continue
        const code = r.reason instanceof Error ? r.reason.message : 'unknown'
        if (code === 'storage.paid' || code === 'ai.response' || isShared(code)) throw r.reason
        unasked = code
      }
    }
    return cost
  }
  /** 定下一章的时间。还没有对好的章，夹在中间重新估计 */
  const finish = async (index: number, reviewed?: number): Promise<number> => {
    const c = chapters[index]
    if (!c) return 0
    const timing: Activity = reviewed === undefined ? { stage: 'timing', index: index + 1 } : { stage: 'review', index: index + 1, units: { done: reviewed, total: chapters.filter((c) => c.count).length } }
    show(timing)
    let timed = await ear.chapter(index)
    let cost = 0
    if (assist && timed.asks.length && (await tools.canAsk())) {
      show({ stage: 'assist', index: index + 1 })
      cost = await askAll(timed.asks)
      show(timing)
      if (!still()) return cost
      timed = await ear.chapter(index)
    }
    const { starts, ends } = timed
    const old = new Map(packsNow().map((p) => [p.chapter, p]))
    const done = new Map<string, TimingPack>([...old].filter(([, p]) => p.by === 'align'))
    done.set(c.id, timingPack.parse({ version: 1, chapter: c.id, duration: audio.duration, starts, ends, by: 'align' }))
    const packs = estimated(outline, audio.duration, done)
    const changed = packs.filter((p) => JSON.stringify(p) !== JSON.stringify(old.get(p.chapter)))
    const now = content()
    if (now && still() && changed.length) {
      await writes.save(heardAt, async () => {
        if (getData().library.book(bookId)?.recording?.audio.id !== audio.id) return
        await contentStore.putAll(Object.fromEntries(changed.map((p) => [`books/${bookId}/timing/${audio.id}/${p.chapter}.json`, p])))
        const latest = content() ?? now
        dataStore.setContent([[bookId, { ...latest, timing: { ...latest.timing, [audio.id]: packs } }]])
      })
    }
    if (!still()) return cost
    written[index] = true
    show(timing)
    ready.delete(index)
    return cost
  }
  /** 全部识别好了，从头到尾再比一遍：不管中间断过几次、先做的哪一章，结果都一样 */
  const conclude = async (): Promise<Progress | null> => {
    unasked = null
    await place(0)
    if (!found) throw new Error('align.nothing')
    let cost = 0
    let reviewed = 0
    for (const [i, c] of chapters.entries()) if (c.count && still()) cost += await finish(i, reviewed++)
    if (unasked) throw new Error(unasked)
    if (!still()) return progress(cost)
    show({ stage: 'save' })
    run(setAudio({ bookId, audio: { ...audio, timing: 'align' } }))
    await dataStore.confirmed()
    return cost ? progress(cost) : null
  }

  try {
    await ear.open({ id: bookId, sample: record.sample, chapters: record.chapters }, book.lang.code, pieces.length)
    const answers: Record<string, boolean> = {}
    for (const path of await readPaid(() => contentStore.list(`${askedAt}/`))) {
      const saved = await readPaid(async () => askedPack.parse(await contentStore.read(path)))
      answers[path.slice(askedAt.length + 1, -'.json'.length)] = saved.here
    }
    await ear.answer(answers)
    for (const [i, p] of pieces.entries()) {
      const saved = await readPaid(async () => {
        const data = await contentStore.read(pathOf(heardAt, i))
        return data == null ? null : heardPack.parse(data)
      })
      if (!saved || saved.from !== p.from || saved.to !== p.to) continue
      await ear.hear(i, saved)
      heard[i] = true
    }
    // 原生批次未收回时，本机缓存可能少于已识别数。等读到原生状态再刷新。
    const native = hasNativeAiQueue()
    if (!native || heard.every(Boolean)) {
      show()
      // 连着的一串只要比一遍
      for (let i = 0; i < pieces.length; i++) if (heard[i] && !heard[i + 1]) await place(i)
    }

    // 有后台队列的平台（Android、桌面版），逐片切割并以有界分块写入本空间原生暂存文件（绝不整批 Base64 堆内存），
    // 队列只传受限句柄；若原生阶段失败或暂停则中止，不回落前端 fill() 重复付费。
    if (native) {
      const missingIndices = pieces.map((_, i) => i).filter((i) => !heard[i])
      if (missingIndices.length > 0 && still()) {
        const model = modelFor('hear').id
        const query = `model=${encodeURIComponent(model)}&language=${encodeURIComponent(hearing.code)}&punctuate=true&smart_format=true`
        // 先算摘要。已有同一批原生请求时直接监听，不再切片或重复暂存整本录音。
        const nativeItems: NativeAiBatchItem[] = missingIndices.map((i) => ({
          itemId: `piece_${i}`,
          service: 'deepgram',
          operation: 'listen',
          query,
          inputDigest: digestStrings([audio.id, String(i), String(pieces[i]?.from), String(pieces[i]?.to), model]),
        }))
        const alignItems: SerializableAlignItem[] = []
        if (nativeItems.length > 0 && still()) {
          const base = pieces.length - nativeItems.length
          const outcome = await handoffNativeAiBatch({
            manualResume,
            progressBase: base,
            progress(activity, done) {
              received = base + done
              show(activity)
            },
            async prepareItems() {
              for (const [n, i] of missingIndices.entries()) {
                if (!still()) return
                const p = pieces[i]
                const item = nativeItems[n]
                if (!p || !item) throw new Error('align.failed')
                show({ stage: 'stage', index: i + 1, units: { done: n, total: nativeItems.length } })
                const { sound, at } = await cutter.cut(Math.max(0, p.from - EXTRA), p.to + EXTRA)
                const handle = `align_${bookId}_${audio.id}_${i}`
                const staged = await nativeAiQueue.stageBodyBlob(SPACE, handle, sound, () => !still())
                if (!staged) {
                  if (!still()) return
                  throw new Error('align.failed')
                }
                item.contentType = sound.type || 'audio/mp4'
                item.stagedBodyHandle = staged.handle
                alignItems.push({ itemId: item.itemId, index: i, from: p.from, to: p.to, at, folder: heardAt, path: pathOf(heardAt, i), model, stagedHandle: staged.handle })
              }
              show({ stage: 'queued' })
            },
            businessJobId: alignJob(bookId),
            kind: 'align',
            bookId,
            title: bookTitleOf(bookId),
            model,
            concurrency: Math.min(3, tools.parallel),
            items: nativeItems,
            alignItems,
            running: still,
          })
          if (outcome.status === 'failed' || outcome.status === 'lost') throw new Error('align.failed')
          if (outcome.status === 'paused_user' || outcome.status === 'cancelled') {
            close()
            return null
          }
          show({ stage: 'receive' })
          for (const i of missingIndices) {
            const p = pieces[i]
            if (!p) continue
            const saved = await readPaid(async () => {
              const data = await contentStore.read(pathOf(heardAt, i))
              return data == null ? null : heardPack.parse(data)
            })
            if (!saved || saved.from !== p.from || saved.to !== p.to) throw new Error('align.failed')
            await ear.hear(i, saved)
            heard[i] = true
          }
          for (let i = 0; i < pieces.length; i++) if (heard[i] && !heard[i + 1]) await place(i)
        }
      }
    }
  } catch (error) {
    close()
    throw error
  }
  return {
    async close() {
      const rest = await Promise.all(going.values())
      close()
      if (!rest.length) return
      let cost = 0
      for (const { index, piece } of rest) {
        if (!piece) continue
        heard[index] = true
        cost += hearPrice(piece.model, piece.to - piece.from)
      }
      // 停下时已发出的请求仍可返回，最后一次预览之后存好的段也要记上。
      const last = progress(cost)
      const saved = heard.filter(Boolean).length
      return { ...last, activity: { stage: current.stage, alignment: { heard: saved, pieces: pieces.length, written: last.done - saved, chapters: last.total - pieces.length } } }
    },
    async step() {
      writes.check(heardAt)
      if (!still()) return null
      const near = nearOf(bookId)
      if (heard.every(Boolean) && !ready.size) return conclude()
      if (!ready.size) {
        if (!found && heard.filter(Boolean).length >= HOPELESS) throw new Error('align.nothing')
        fill()
        if (current.stage !== 'cut') show({ stage: 'recognize' })
        const { index, piece, error } = await Promise.race(going.values())
        going.delete(index)
        if (!piece) throw error
        await ear.hear(index, piece)
        heard[index] = true
        await place(index)
        return progress(hearPrice(piece.model, piece.to - piece.from))
      }
      return progress(
        await finish(
          nextChapter(
            chapters.map((_, i) => !ready.has(i)),
            near,
          ),
        ),
      )
    },
  }
}

/** 登记“对齐”怎么做。要在 queue.start() 以前 */
export function registerAlign(openEar: Tools['openEar'], fake: Partial<Omit<Tools, 'openEar'>> = {}): void {
  const tools: Tools = Object.defineProperties({ openEar } as Tools, { ...Object.getOwnPropertyDescriptors(REAL), ...Object.getOwnPropertyDescriptors(fake) })
  queue.register('align', {
    lane: 'paid',
    hopeless: (code) => code === 'storage.unsaved' || code.startsWith('align.') || code.endsWith('.refused'),
    async open(job, running, manualResume, preview) {
      await settleNativeAi(job, running, manualResume, preview)
      if (!running()) return null
      const { bookId, alignAssist, alignAudioId } = job
      const runner = await orOffline(openAlign(bookId, tools, running, alignAssist === true, alignAudioId, manualResume, preview))
      return runner && { step: () => orOffline(runner.step()), close: runner.close }
    },
  })
  /** 做到一半移除了书或录音的。撤销回来时接着做 */
  const dropped = new Map<string, { audio: string; assist: boolean }>()
  const soundOf = (book: { removedAt: number | null; audio: { id: string } | null } | undefined) => (book && book.removedAt === null ? (book.audio?.id ?? null) : null)
  dataStore.subscribe(({ records: { books } }, { records: { books: old } }) => {
    if (books === old) return
    for (const [id, was] of old) {
      const [now, then] = [soundOf(books.get(id)), soundOf(was)]
      if (now === then) continue
      const job = queue.jobs.getState()[alignJob(id)]
      if (then && job) {
        if (job.state !== 'done') dropped.set(id, { audio: then, assist: job.alignAssist === true })
        queue.drop(job.id)
      } else if (now && dropped.get(id)?.audio === now) {
        const assist = dropped.get(id)?.assist === true
        dropped.delete(id)
        void startAlign(id, assist)
      }
    }
  })
}
/** 开始对齐。以前做到一半的，从那里接着做 */
export function startAlign(bookId: string, alignAssist = false): Promise<void> {
  const book = getData().library.book(bookId)
  if (!book?.recording) return Promise.resolve()
  const total = piecesOf(book.recording.duration).length + book.chapters.filter((c) => c.count).length
  return queue.add({ id: alignJob(bookId), kind: 'align', bookId, alignAssist, alignAudioId: book.recording.audio.id, done: 0, total })
}
