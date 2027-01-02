import { type Book, type Chapter, cloud, dataStore, type ExplainRow, type ExplainTable, explainKey, explainPrefix, getData, hasLetters, loadAround, positionOf, type Sentence } from '../../data/index.ts'
import { type ExplanationIssue, report as log } from '../../diagnostics.ts'
import { handleFailure } from '../../errors.ts'
import { hasNativeAiQueue, stayAwake } from '../../platform/index.ts'
import { PER_LETTER, type Price } from '../models.ts'
import { bookTitleOf, buildNativeExplainRequestItem, currentExplainModelId, handoffNativeAiBatch, type SerializableExplainItem, settleNativeAi, toSerializableExplainItem } from '../native/index.ts'
import { type Preview, type Progress, queue, type Runner } from '../queue/index.ts'
import { readPaid, explanationWrites as writes } from '../save.ts'
import { codeOf, retrySchedule } from '../send.ts'
import type { Ask } from './ask.ts'
import { makeBatch, optionalWords, refusedRow } from './make.ts'
import type { Names } from './names.ts'
import { bare, jobIn, wholeText } from './near.ts'
import { isSimplified } from './simpler.ts'

/** 一次问几句，同时问几次 */
const BATCH = 20
const AT_ONCE = 4
/** 首轮、仅补缺失项、逐句。 */
const TRIES = 3
/** 一批大约多少秒，用来说要多久 */
const BATCH_SECONDS = 25

/** 省一半，或者快一点 */
export type Speed = 'flex' | 'fast'
export interface ExplainAim {
  bookId: string
  chapterId: string
  native: string
  speed: Speed
  /** 比这个时间旧的重新解释。0 是有的都不动 */
  since: number
}
const START = 'explain/'
/** 编号里写着要做什么，所以同一件事不会排两次，关掉以后也知道从哪里接着做 */
export const explainJob = ({ bookId, chapterId, native, speed, since }: ExplainAim): string => START + [bookId, chapterId, native, speed, since].map((x) => encodeURIComponent(x)).join('/')
export function readExplainJob(id: string): ExplainAim | null {
  const [bookId, chapterId, native, speed, since] = id.startsWith(START) ? id.slice(START.length).split('/').map(decodeURIComponent) : []
  return bookId && chapterId && native && (speed === 'flex' || speed === 'fast') ? { bookId, chapterId, native, speed, since: Number(since) } : null
}

/** 没有读进来的章核对目录里的原文和分词版本，不能只数句子编号。 */
export function explainedIn(book: Book, chapter: Chapter, have: ReadonlySet<string>): { done: number; total: number } {
  if (!chapter.blocks) {
    const prefix = explainPrefix(book.id, book.record.explainLang)
    let done = 0
    for (let i = 0; i < chapter.count; i++) {
      const index = chapter.from + i
      const s = book.sentences[index]
      if (s && s.explained !== 'no') done++
      else if (have.size && chapter.explainVersions?.[i] && have.has(`${prefix}${book.ids[index]}/${chapter.explainVersions[i]}`)) done++
    }
    return { done, total: chapter.count }
  }
  const list = book.sentences.slice(chapter.from, chapter.from + chapter.count).filter((s) => s && hasLetters(s.text))
  return { done: list.filter((s) => s?.explained !== 'no').length, total: list.length }
}

/** 最近实际花的：每个字多少美元，按原价算。做得不够多的不算数 */
export function costPerLetter(rows: readonly ExplainRow[], model: { id: string; price: Price | null }): number | null {
  const mine = rows.filter((r) => r.cost > 0 && r.model === model.id)
  const letters = mine.reduce((n, r) => n + r.text.length, 0)
  if (letters >= 400) return mine.reduce((n, r) => n + r.cost * (r.flex ? 2 : 1), 0) / letters
  return model.price && model.price.input * PER_LETTER.input + model.price.output * PER_LETTER.output
}
export interface ExplainPlan {
  /** 还差几句，大约多少字 */
  left: number
  total: number
  letters: number
}
/** 开始以前先说清楚。存过的不算 */
export function planExplain(book: Book, chapter: Chapter, have: ReadonlySet<string>, again = false): ExplainPlan {
  const { done, total } = explainedIn(book, chapter, have)
  const left = again ? total : total - done
  return { left, total, letters: total ? Math.round((chapter.characters * left) / total) : 0 }
}
export const priceOf = (letters: number, perLetter: number | null, speed: Speed): number | null => (perLetter === null ? null : letters * perLetter * (speed === 'flex' ? 0.5 : 1))
/** 快一点做要几秒。省一半的说不准 */
export const secondsFor = (left: number): number => Math.ceil(left / BATCH / AT_ONCE) * BATCH_SECONDS

export interface ExplainChapterTools {
  ask: Ask
  table: Pick<ExplainTable, 'get' | 'put' | 'under'>
  names: Pick<Names, 'of' | 'prepare'>
  /** 存第一句以前，请浏览器不要自动清理 */
  keep(): void
  stayAwake(): () => void
  now?(): number
}
interface Batch {
  list: Sentence[]
  number?: number
  attempt?: number
  /** 从里面找被拒绝的那一句，所以不带前后文 */
  narrow?: true
}
type News = { done: number; cost: number; error?: unknown }

const bookNow = (bookId: string) => {
  const book = getData().library.book(bookId)
  return book?.record.removedAt === null ? book : undefined
}
/** 从还没有的那几句接着做：正在读的地方往后，最后补前面的 */
export async function openExplain(id: string, { ask: request, table, names, keep, stayAwake, now = Date.now }: ExplainChapterTools, running: () => boolean = () => true, manualResume?: boolean): Promise<Runner | null> {
  const aim = readExplainJob(id)
  if (!aim) return null
  const { bookId, native, speed, since } = aim
  const target = () => bookNow(bookId)?.chapters.find((c) => c.id === aim.chapterId)
  if (!target()?.done) return null
  // 别的设备解释过的，不再花钱
  await cloud.freshen(bookId)
  const fresh = target()
  if (!fresh?.done) return null
  await loadAround(bookId, fresh.index)
  const loaded = bookNow(bookId)
  if (running() && loaded?.record.explainLang === native && loaded.explanationState) await dataStore.retryExplanations(bookId)
  // 读进来以后书是新的一份
  const start = bookNow(bookId)
  const chapter = target()
  if (!start || !chapter?.done || start.record.explainLang !== native || !running()) return null
  if (start.explanationState) throw new Error('storage.cache')
  const all = start.sentences.slice(chapter.from, chapter.from + chapter.count).filter((s) => s !== undefined)
  const group = explainPrefix(bookId, native, chapter.id)
  writes.check(group)
  const have = new Map((await readPaid(() => table.under(group))).map((r) => [r.key, r]))
  const keyOf = (s: Sentence) => explainKey(bookId, native, s)
  const wanted = all.filter((s) => hasLetters(s.text))
  const isLeft = (s: Sentence) => (since ? (have.get(keyOf(s))?.madeAt ?? 0) < since : s.explained === 'no' && !have.has(keyOf(s)))
  const near = Math.max(0, positionOf(getData(), start))
  const left = wanted.filter(isLeft)
  const todo: Batch[] = split([...left.filter((s) => s.index >= near), ...left.filter((s) => s.index < near)])
  if (!wanted.length) return null
  todo.forEach((batch, i) => {
    batch.number = i + 1
  })
  function retryMissing(batch: Batch, missing: Sentence[], issue: ExplanationIssue) {
    const attempt = batch.attempt ?? 1
    const single = attempt === TRIES ? missing[0] : undefined
    log({ area: 'explain', recovering: true, code: 'explain.bad', level: single ? 'error' : 'warning', operation: batch.number ?? 1, explanation: { attempt, issue, count: missing.length, ...(single && { line: single.index + 1, sentence: single.text }) } })
    if (single) return false
    const next = { ...batch, attempt: attempt + 1 }
    if (next.attempt === TRIES) todo.push(...missing.map((s) => ({ ...next, list: [s] })))
    else todo.push({ ...next, list: missing })
    return true
  }

  // 排队期间改过的句子留到下次点读或准备，不能把新分词当成本次选中的版本。
  async function prepareBatch(batch: Batch) {
    const book = bookNow(bookId)
    if (!book || book.record.explainLang !== native) return null
    const draft = jobIn(book, batch.list, [])
    const found = await names.of(book, wholeText(draft))
    const latest = bookNow(bookId)
    if (!latest || latest.record.explainLang !== native) return null
    const list = batch.list.flatMap((s) => {
      const current = latest.sentences[latest.indexOf(s.id)]
      return current && current.id === s.id && current.text === s.text && current.tokenHash === s.tokenHash && (since || current.explained === 'no') ? [current] : []
    })
    if (!list.length) return null
    const job = jobIn(latest, list, found)
    return { list, job: batch.narrow ? bare(job) : job }
  }

  // 有后台队列的平台（Android、桌面版），将剩余批次按纯可序列化白名单 DTO 交给它执行，失败时上抛不假完成
  if (hasNativeAiQueue() && todo.length > 0) {
    let phase: 'idle' | 'done' = 'idle'
    let terminalFailure = false
    const sleep = stayAwake()
    const release = dataStore.pin(bookId, chapter.id)
    keep()
    return {
      async close() {
        release()
        sleep()
      },
      async step(preview) {
        if (phase === 'done' || !running()) return null
        const book = bookNow(bookId)
        if (!book || book.record.explainLang !== native) return null
        const model = currentExplainModelId()
        const simplified = isSimplified(model)
        preview?.({ activity: { stage: 'names' } })
        const nativeItems = []
        const explainItems: SerializableExplainItem[] = []
        const round = todo.splice(0)
        const sent = new Map<string, Batch>()
        for (let i = 0; i < round.length; i++) {
          const b = round[i]
          if (!b?.list.length) continue
          const prepared = await prepareBatch(b)
          if (!prepared) continue
          const { job } = prepared
          const itemId = `${b.attempt === TRIES ? 'single' : 'batch'}_${b.attempt ?? 1}_${i}`
          sent.set(itemId, { ...b, list: prepared.list })
          const serializable = toSerializableExplainItem(itemId, job, job.lines.map(job.keyOf), model, speed)
          if (b.attempt === TRIES && prepared.list[0]) serializable.single = { batch: b.number ?? i + 1, line: prepared.list[0].index + 1 }
          nativeItems.push(buildNativeExplainRequestItem(serializable))
          explainItems.push(serializable)
        }
        if (!nativeItems.length) {
          phase = 'done'
          return null
        }
        const outcome = await handoffNativeAiBatch({
          businessJobId: id,
          kind: 'explain',
          bookId,
          chapterId: chapter.id,
          title: bookTitleOf(bookId),
          nativeLang: native,
          model,
          concurrency: AT_ONCE,
          items: nativeItems,
          explainItems,
          running,
          manualResume,
          progress: (activity, done, total) => preview?.({ activity: { ...activity, units: { done, total } } }),
        })
        // 对方不收带重新切词的格式：这一次才知道的，没做成的换简单的格式再排一次
        const refused = outcome.status === 'failed' && !simplified && isSimplified(model)
        if ((outcome.incomplete || refused) && running()) {
          const stored = new Map((await readPaid(() => table.under(group))).map((row) => [row.key, row.madeAt]))
          const missingIn = (batch: Batch) => batch.list.filter((s) => (stored.get(keyOf(s)) ?? -1) < since)
          for (const item of outcome.incomplete ?? []) {
            const batch = sent.get(item.itemId)
            if (!batch || !item.issue) throw new Error('explain.bad')
            const missing = missingIn(batch)
            if (missing.length && !retryMissing(batch, missing, item.issue)) terminalFailure = true
          }
          if (!outcome.incomplete) todo.push(...[...sent.values()].map((batch) => ({ ...batch, list: missingIn(batch) })).filter((batch) => batch.list.length))
          if (todo.length) return { done: wanted.filter((s) => !isLeft(s) || (stored.get(keyOf(s)) ?? -1) >= since).length, total: wanted.length, cost: 0 }
        } else if (outcome.status === 'failed' || outcome.status === 'lost') throw new Error('explain.bad')
        if (terminalFailure) throw new Error('explain.bad')
        if (outcome.status === 'paused_user' || outcome.status === 'cancelled') return null
        phase = 'done'
        return null
      },
    }
  }

  const mine = new Set<string>()
  /** 单独点过的那一句先做好了，不盖掉 */
  const save = (row: ExplainRow, final?: Map<string, ExplainRow>) =>
    writes.save(group, async (retry) => {
      const result = final?.get(row.key) ?? row
      const old = !retry && mine.has(row.key) ? undefined : await table.get(row.key)
      if (old && (retry ? old.madeAt > result.madeAt : old.madeAt >= since)) return
      await table.put([result])
      mine.add(row.key)
    })

  let done = wanted.length - left.length
  let made = done
  let reason = ''
  let named = false
  const busy = new Set<Promise<void>>()
  let closed = false
  const current = () => {
    const book = bookNow(bookId)
    return book?.record.explainLang === native && !book.explanationState
  }
  const active = () => !closed && running() && current() && !writes.blocked(group)
  let report: Preview | undefined
  let retryAt: number | undefined
  const onRetry = retrySchedule((time) => {
    retryAt = time
    report?.({ activity: { stage: 'explain', retryAt } })
  })
  const ask: Ask = async (prompt, how, onText) => {
    writes.check(group)
    if (!active()) throw new Error('stopped')
    return request(prompt, { ...how, running: active, onRetry }, onText)
  }
  const news: News[] = []
  let wake: (() => void) | null = null
  const tell = (n: News) => {
    news.push(n)
    wake?.()
  }
  const sleep = stayAwake()
  if (todo.length) keep()
  // 每一批发出前都要读最新的正文，直到最后一批写完。期间用户可能在读其他章节。
  const release = dataStore.pin(bookId, chapter.id)

  async function run(batch: Batch): Promise<void> {
    const prepared = await prepareBatch(batch)
    if (!prepared) return tell({ done: batch.list.length, cost: 0 })
    const { list, job } = prepared
    if (list.length < batch.list.length) tell({ done: batch.list.length - list.length, cost: 0 })
    const saved = new Set<number>()
    const saving: Promise<void>[] = []
    const final = new Map<string, ExplainRow>()
    const unsaved = new Set<string>()
    let writeError: unknown
    const pace = speed
    let cost = 0
    let issue: ExplanationIssue = 'invalid-response'
    const failed = new Map<number, string>()
    try {
      const got = await makeBatch({ ask, now }, job, pace, {
        // 来一句存一句，断了只补没有的
        onRow(row, index) {
          // 整批可能还要几十秒才回来，写入失败要当场接住。
          saving.push(
            save(row, final).then(
              () => {
                saved.add(index)
                tell({ done: 1, cost: 0 })
              },
              (error: Error) => {
                unsaved.add(row.key)
                writeError ??= error
              },
            ),
          )
        },
      })
      cost += got.cost
      await Promise.all(saving)
      // 花了多少现在才知道，再存一次；缺了词的一起补
      const fixed = new Map((writeError || !active() ? [] : await optionalWords({ ask }, job, got.rows, pace)).map((r) => [r.key, r]))
      for (const r of fixed.values()) cost += r.cost - (got.rows.find((x) => x.key === r.key)?.cost ?? 0)
      // 整批都已付费。一句没存下，也要收好其余句子；流式写入失败的补存时改用附有费用的完整结果。
      const streamed = saved.size
      for (const r of got.rows) {
        const row = fixed.get(r.key) ?? r
        final.set(row.key, row)
        if (unsaved.has(row.key) && !mine.has(row.key)) continue
        try {
          await save(row)
          const index = list.findIndex((s) => s.id === row.sentenceId)
          if (index >= 0) saved.add(index)
        } catch (error) {
          writeError ??= error
        }
      }
      const more = saved.size - streamed
      if (more > 0) tell({ done: more, cost: 0 })
      if (writeError) throw writeError
      made += got.rows.length
      issue = got.issue
      for (const [index, code] of got.failed) if (!saved.has(index)) failed.set(index, code)
    } catch (error) {
      await Promise.all(saving)
      made += saved.size
      const cause = writeError ?? error
      const code = codeOf(cause)
      if (code !== 'content' && code !== 'explain.bad') {
        const missing = list.filter((_, i) => !saved.has(i))
        if (missing.length) todo.unshift({ ...batch, list: missing })
        if (cost) tell({ done: 0, cost })
        // 弹性档没有空位。不自己换成快的，因为贵一倍
        return tell({ done: 0, cost: 0, error: code === 'openrouter.busy' && speed === 'flex' ? new Error('explain.full') : cause })
      }
      list.forEach((_, i) => {
        if (!saved.has(i)) failed.set(i, code)
      })
    }
    await sort(list, failed, job, batch, issue)
    tell({ done: 0, cost })
  }
  /** 没有做好的：被拒绝的对半分开找，别的再试几次 */
  async function sort(list: readonly Sentence[], failed: ReadonlyMap<number, string>, job: Parameters<typeof refusedRow>[0], batch: Batch, issue: ExplanationIssue) {
    const narrow = batch.narrow
    const refused = list.filter((_, i) => failed.get(i) === 'content')
    const [only] = refused
    if (refused.length === 1 && only && narrow) {
      retryMissing({ ...batch, attempt: TRIES }, refused, 'filtered')
      for (const row of refusedRow(job, list.indexOf(only), now())) await save(row)
      reason ||= 'content'
      tell({ done: 1, cost: 0 })
    } else if (refused.length) {
      const half = Math.ceil(refused.length / 2)
      const parts = [refused.slice(0, half), refused.slice(half)].filter((x) => x.length)
      todo.unshift(...parts.map((x) => ({ ...batch, list: x, narrow: true as const })))
    }
    const again: Sentence[] = []
    for (const [i, code] of failed) {
      const s = list[i]
      if (!s || code === 'content') continue
      again.push(s)
    }
    const code = [...failed.values()].find((c) => c !== 'content')
    if (
      again.length &&
      !retryMissing(
        batch,
        again.sort((a, b) => a.index - b.index),
        issue,
      )
    )
      reason = code ?? 'explain.bad'
  }

  const progress = (cost: number): Progress => ({ done: Math.min(done, wanted.length), total: wanted.length, cost })
  return {
    async close() {
      closed = true
      await Promise.all(busy)
      release()
      sleep()
      if (!news.length) return
      for (const it of news) done += it.done
      return progress(news.reduce((sum, it) => sum + it.cost, 0))
    },
    async step(preview) {
      const latest = bookNow(bookId)
      if (!running() || latest?.record.explainLang !== native) return null
      if (latest.explanationState) throw new Error('storage.cache')
      if (!news.length) writes.check(group)
      if (!named && todo.length) {
        preview?.({ activity: { stage: 'names' } })
        named = true
        const book = bookNow(bookId)
        // 问不到也不要紧，前面几句里多半看得出是谁
        return progress(
          book
            ? await names.prepare(book, active).catch((error) => {
                const code = codeOf(error)
                if (code.startsWith('storage.')) throw error
                if (code !== 'stopped') handleFailure(error, { area: 'explain', code: 'ai.optional', level: 'warning', recovering: true })
                return 0
              })
            : 0,
        )
      }
      report = preview
      preview?.({ activity: { stage: 'explain', retryAt } })
      while (!news.length && busy.size < AT_ONCE && todo.length && active()) {
        const batch = todo.shift()
        if (!batch) break
        const work = run(batch)
          .catch((error) => tell({ done: 0, cost: 0, error }))
          .finally(() => {
            busy.delete(work)
            wake?.()
          })
        busy.add(work)
      }
      if (!news.length && busy.size)
        await new Promise<void>((go) => {
          wake = go
        })
      wake = null
      const it = news.shift()
      if (it) {
        done += it.done
        if (it.error) throw it.error
        return progress(it.cost)
      }
      if (busy.size || todo.length) return progress(0)
      if (reason && (!made || reason !== 'content')) throw new Error(reason)
      preview?.({ activity: { stage: 'save' } })
      // 没有字的句子也记一行，不用读正文就数得清一章做完没有
      const quiet = all.filter((s) => !hasLetters(s.text) && !have.has(keyOf(s)))
      if (quiet.length) await table.put(quiet.map((s) => ({ key: keyOf(s), bookId, native, sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, translation: s.text, structure: '', words: [], phrases: [], grammar: [], model: '', prompt: 0, flex: false, cost: 0, madeAt: now() })))
      return null
    },
  }
}
/** 每批最多几句，中间隔得太远的不放在一起 */
function split(list: readonly Sentence[]): Batch[] {
  const out: Batch[] = []
  for (const s of list) {
    const last = out.at(-1)?.list
    const [first, before] = [last?.[0], last?.at(-1)]
    if (last && first && before && last.length < BATCH && s.index > before.index && s.index - first.index < BATCH * 2) last.push(s)
    else out.push({ list: [s] })
  }
  return out
}

/** 这几种再试也一样，马上说没做成 */
const HOPELESS = ['explain.full', 'explain.bad', 'explain.blind', 'content', 'openrouter.refused']
const matchesLanguage = ({ id }: { id: string }): boolean => {
  const aim = readExplainJob(id)
  const book = aim && getData().records.books.get(aim.bookId)
  return !aim || !book || book.explainLang === aim.native
}
let stopWatching: (() => void) | undefined
/** 登记“准备一章的解释”怎么做。要在 queue.start() 以前 */
export function registerExplain(tools: Omit<ExplainChapterTools, 'stayAwake'> & Partial<ExplainChapterTools>): void {
  stopWatching?.()
  stopWatching = dataStore.subscribe((now, old) => {
    if (now.records.books === old.records.books) return
    for (const job of Object.values(queue.jobs.getState())) {
      if (job.kind !== 'explain' || job.state === 'done' || job.state === 'failed' || (job.state === 'paused' && !job.error)) continue
      if (!matchesLanguage(job)) queue.pause(job.id)
    }
  })
  queue.register('explain', {
    lane: 'paid',
    canRun: matchesLanguage,
    hopeless: (code) => HOPELESS.includes(code),
    open: async (job, running, manual, preview) => {
      await settleNativeAi(job, running, manual, preview)
      if (!running()) return null
      return openExplain(job.id, { stayAwake, ...tools }, running, manual)
    },
  })
}
export const startExplain = (aim: ExplainAim, plan: Pick<ExplainPlan, 'left' | 'total'>): Promise<void> => queue.add({ id: explainJob(aim), kind: 'explain', bookId: aim.bookId, done: plan.total - plan.left, total: plan.total })
/** 弹性档没有空位时，换成快的接着做。做好的都还在 */
export function hurry(jobId: string): void {
  const aim = readExplainJob(jobId)
  const job = queue.jobs.getState()[jobId]
  if (!aim || !job || !matchesLanguage(job)) return
  queue.drop(jobId)
  void queue.add({ id: explainJob({ ...aim, speed: 'fast' }), kind: 'explain', bookId: aim.bookId, done: job.done, total: job.total }, 'first')
}
