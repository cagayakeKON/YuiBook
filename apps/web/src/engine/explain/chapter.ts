import { type Book, type Chapter, cloud, type ExplainRow, type ExplainTable, explainKey, explainPrefix, getData, hasLetters, loadAround, positionOf, type Sentence } from '../../data/index.ts'
import { stayAwake } from '../../platform/index.ts'
import { PER_LETTER, type Price } from '../models.ts'
import { type Progress, queue, type Runner } from '../queue/index.ts'
import { codeOf } from '../send.ts'
import type { Ask } from './ask.ts'
import { fillWords, makeBatch, refusedRow } from './make.ts'
import type { Names } from './names.ts'
import { bare, jobIn, wholeText } from './near.ts'

/** 一次问几句，同时问几次 */
const BATCH = 20
const AT_ONCE = 4
/** 同一句最多问几次 */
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

/** 这一章有几句要解释的，有了几句。没有读进来的章，靠存着的编号数 */
export function explainedIn(book: Book, chapter: Chapter, have: ReadonlySet<string>): { done: number; total: number } {
  if (!chapter.blocks) return { done: book.ids.slice(chapter.from, chapter.from + chapter.count).filter((id) => have.has(id)).length, total: chapter.count }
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
  /** 从里面找被拒绝的那一句，所以不带前后文 */
  narrow?: true
}
type News = { done: number; cost: number; error?: unknown }

const bookNow = (bookId: string) => {
  const book = getData().library.book(bookId)
  return book?.record.removedAt === null ? book : undefined
}
/** 从还没有的那几句接着做：正在读的地方往后，最后补前面的 */
export async function openExplain(id: string, { ask, table, names, keep, stayAwake, now = Date.now }: ExplainChapterTools): Promise<Runner | null> {
  const aim = readExplainJob(id)
  const chapter = aim && bookNow(aim.bookId)?.chapters.find((c) => c.id === aim.chapterId)
  if (!aim || !chapter?.done) return null
  const { bookId, native, speed, since } = aim
  // 别的设备解释过的，不再花钱
  await cloud.freshen(bookId)
  await loadAround(bookId, chapter.index)
  // 读进来以后书是新的一份
  const start = bookNow(bookId)
  if (!start || start.record.explainLang !== native) return null
  const all = start.sentences.slice(chapter.from, chapter.from + chapter.count).filter((s) => s !== undefined)
  const have = new Map((await table.under(explainPrefix(bookId, native, chapter.id))).map((r) => [r.key, r]))
  const keyOf = (s: Sentence) => explainKey(bookId, native, s)
  const wanted = all.filter((s) => hasLetters(s.text))
  const isLeft = (s: Sentence) => (since ? (have.get(keyOf(s))?.madeAt ?? 0) < since : s.explained === 'no' && !have.has(keyOf(s)))
  const near = Math.max(0, positionOf(getData(), start))
  const left = wanted.filter(isLeft)
  const todo: Batch[] = split([...left.filter((s) => s.index >= near), ...left.filter((s) => s.index < near)])
  if (!wanted.length) return null

  const tries = new Map<string, number>()
  const mine = new Set<string>()
  /** 单独点过的那一句先做好了，不盖掉 */
  const save = async (row: ExplainRow) => {
    const old = mine.has(row.key) ? undefined : await table.get(row.key)
    if (old && old.madeAt >= since) return
    mine.add(row.key)
    await table.put([row])
  }

  let done = wanted.length - left.length
  let made = done
  let reason = ''
  let named = false
  let busy = 0
  const news: News[] = []
  let wake: (() => void) | null = null
  const tell = (n: News) => {
    news.push(n)
    wake?.()
  }
  const sleep = stayAwake()
  if (todo.length) keep()

  async function run(batch: Batch): Promise<void> {
    const book = bookNow(bookId)
    // 做到一半改过的句子，等点到时再问
    const list = batch.list.flatMap((s) => {
      const it = book?.sentences[book.indexOf(s.id)]
      return it && hasLetters(it.text) ? [it] : []
    })
    if (!book || !list.length) return tell({ done: batch.list.length, cost: 0 })
    const draft = jobIn(book, list, [])
    const whole = { ...draft, names: await names.of(book, wholeText(draft)) }
    const job = batch.narrow ? bare(whole) : whole
    const saved = new Set<number>()
    const saving: Promise<void>[] = []
    const pace = speed
    let cost = 0
    const failed = new Map<number, string>()
    try {
      const got = await makeBatch({ ask, now }, job, pace, {
        // 来一句存一句，断了只补没有的
        onRow(row, index) {
          saved.add(index)
          saving.push(save(row).then(() => tell({ done: 1, cost: 0 })))
        },
      })
      await Promise.all(saving)
      cost += got.rows.reduce((n, r) => n + r.cost, 0)
      // 花了多少现在才知道，再存一次；缺了词的一起补
      const fixed = new Map((await fillWords({ ask }, job, got.rows, pace).catch(() => [])).map((r) => [r.key, r]))
      for (const r of fixed.values()) cost += r.cost - (got.rows.find((x) => x.key === r.key)?.cost ?? 0)
      for (const r of got.rows) await save(fixed.get(r.key) ?? r)
      const more = got.rows.length - saved.size
      if (more > 0) tell({ done: more, cost: 0 })
      made += got.rows.length
      for (const [index, code] of got.failed) if (!saved.has(index)) failed.set(index, code)
    } catch (error) {
      await Promise.all(saving).catch(() => undefined)
      made += saved.size
      const code = codeOf(error)
      if (code !== 'content') {
        todo.unshift({ ...batch, list: list.filter((_, i) => !saved.has(i)) })
        // 弹性档没有空位。不自己换成快的，因为贵一倍
        return tell({ done: 0, cost, error: code === 'openrouter.busy' && speed === 'flex' ? new Error('explain.full') : error })
      }
      list.forEach((_, i) => {
        if (!saved.has(i)) failed.set(i, code)
      })
    }
    await sort(list, failed, job, batch.narrow)
    tell({ done: 0, cost })
  }
  /** 没有做好的：被拒绝的对半分开找，别的再试几次 */
  async function sort(list: readonly Sentence[], failed: ReadonlyMap<number, string>, job: Parameters<typeof refusedRow>[0], narrow = false) {
    const refused = list.filter((_, i) => failed.get(i) === 'content')
    const [only] = refused
    if (refused.length === 1 && only && narrow) {
      for (const row of refusedRow(job, list.indexOf(only), now())) await save(row)
      reason = 'content'
      tell({ done: 1, cost: 0 })
    } else if (refused.length) {
      const half = Math.ceil(refused.length / 2)
      const parts = [refused.slice(0, half), refused.slice(half)].filter((x) => x.length)
      todo.unshift(...parts.map((x) => ({ list: x, narrow: true as const })))
    }
    const again: Sentence[] = []
    for (const [i, code] of failed) {
      const s = list[i]
      if (!s || code === 'content') continue
      const n = (tries.get(s.id) ?? 0) + 1
      tries.set(s.id, n)
      if (n < TRIES) again.push(s)
      else {
        reason = code
        tell({ done: 1, cost: 0 })
      }
    }
    if (again.length) todo.push({ list: again.sort((a, b) => a.index - b.index) })
  }

  const progress = (cost: number): Progress => ({ done: Math.min(done, wanted.length), total: wanted.length, cost })
  return {
    close: sleep,
    async step() {
      if (!bookNow(bookId)) return null
      if (!named && todo.length) {
        named = true
        const book = bookNow(bookId)
        // 问不到也不要紧，前面几句里多半看得出是谁
        return progress(book ? await names.prepare(book).catch(() => 0) : 0)
      }
      while (busy < AT_ONCE && todo.length) {
        const batch = todo.shift()
        if (!batch) break
        busy++
        void run(batch)
          .catch((error) => tell({ done: 0, cost: 0, error }))
          .finally(() => {
            busy--
            wake?.()
          })
      }
      if (!news.length && busy)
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
      if (busy || todo.length) return progress(0)
      if (!made && reason) throw new Error(reason)
      // 没有字的句子也记一行，不用读正文就数得清一章做完没有
      const quiet = all.filter((s) => !hasLetters(s.text) && !have.has(keyOf(s)))
      if (quiet.length) await table.put(quiet.map((s) => ({ key: keyOf(s), bookId, native, sentenceId: s.id, text: s.text, translation: s.text, structure: '', words: [], phrases: [], grammar: [], model: '', prompt: 0, flex: false, cost: 0, madeAt: now() })))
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
/** 登记“准备一章的解释”怎么做。要在 queue.start() 以前 */
export function registerExplain(tools: Omit<ExplainChapterTools, 'stayAwake'> & Partial<ExplainChapterTools>): void {
  queue.register('explain', { lane: 'paid', hopeless: (code) => HOPELESS.includes(code), open: ({ id }) => openExplain(id, { stayAwake, ...tools }) })
}
export const startExplain = (aim: ExplainAim, plan: Pick<ExplainPlan, 'left' | 'total'>): Promise<void> => queue.add({ id: explainJob(aim), kind: 'explain', bookId: aim.bookId, done: plan.total - plan.left, total: plan.total })
/** 弹性档没有空位时，换成快的接着做。做好的都还在 */
export function hurry(jobId: string): void {
  const aim = readExplainJob(jobId)
  const job = queue.jobs.getState()[jobId]
  if (!aim || !job) return
  queue.drop(jobId)
  void queue.add({ id: explainJob({ ...aim, speed: 'fast' }), kind: 'explain', bookId: aim.bookId, done: job.done, total: job.total }, 'first')
}
