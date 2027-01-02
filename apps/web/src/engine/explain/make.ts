import type { ExplainRow } from '../../data/index.ts'
import { fallback } from '../../errors.ts'
import { PER_LETTER } from '../models.ts'
import type { Pace } from '../openrouter/chat.ts'
import type { Answer, Ask } from './ask.ts'
import { type Batch, explainPrompt, type Line, PROMPT } from './prompt.ts'
import { isBad, missingWords, type Read, readExplained } from './read.ts'

/** 要解释的一批，和存的时候要用的 */
export interface Job extends Batch {
  bookId: string
  keyOf(line: Line): string
}
/** 一批的结果：做好的，和没有做好的那几句是为什么 */
export interface Made {
  rows: ExplainRow[]
  /** 整次请求的费用，包括没有写对的句子 */
  cost: number
  /** 第几句 → 出错的代码 */
  failed: Map<number, string>
  issue: import('../../diagnostics.ts').ExplanationIssue
}
export interface Making {
  ask: Ask
  now(): number
}

const lettersOf = (b: Pick<Batch, 'lines'>): number => b.lines.reduce((n, l) => n + l.text.length, 0)
/** 几句一起问，花的钱按长短分 */
const rowOf = (job: Job, r: Pick<Read, 'index' | 'explained'>, answer: Answer, pace: Pace, now: number): ExplainRow[] => {
  const line = job.lines[r.index]
  if (!line) return []
  const share = line.text.length / (lettersOf(job) || 1)
  return [{ ...r.explained, key: job.keyOf(line), bookId: job.bookId, native: job.native, sentenceId: line.id, text: line.text, tokenHash: line.tokenHash, model: answer.model, prompt: PROMPT, flex: pace === 'flex', cost: answer.cost * share, madeAt: now }]
}
/** 对方不肯回答的也记一行，不反复花钱去试 */
export const refusedRow = (job: Job, index: number, now: number): ExplainRow[] => rowOf(job, { index, explained: { translation: '', structure: '', words: [], phrases: [], grammar: [] } }, { text: '', finish: 'content', model: '', cost: 0 }, 'now', now).map((r) => ({ ...r, refused: true }))

/**
 * 问一批，读回答，检查。一句写完了就先给 onRow，不等整批。
 * 断在中间的，写完的照样有；译文写完了、后面没有写完的那句也留着。
 */
export async function makeBatch({ ask, now }: Making, job: Job, pace: Pace, { onRow = () => undefined, onPart = () => undefined }: { onRow?(row: ExplainRow, index: number): void; onPart?(read: Read): void } = {}): Promise<Made> {
  const given = new Set<number>()
  const usable = (r: Read) => !isBad(r.explained.translation, job.lang, job.native)
  const answer = await ask(explainPrompt(job), { pace, bookId: job.bookId, about: 60 + lettersOf(job) * PER_LETTER.output }, (text) => {
    for (const r of readExplained(text, job.lines, job.lang)) {
      if (given.has(r.index)) continue
      onPart(r)
      if (!r.whole || !usable(r)) continue
      given.add(r.index)
      // 花了多少要等全部写完才知道，先记 0
      for (const row of rowOf(job, r, { text: '', finish: 'done', model: '', cost: 0 }, pace, now())) onRow(row, r.index)
    }
  })
  const reads = new Map(readExplained(answer.text, job.lines, job.lang).map((r) => [r.index, r]))
  const rows: ExplainRow[] = []
  const failed = new Map<number, string>()
  job.lines.forEach((_, index) => {
    const r = reads.get(index)
    const complete = r?.whole || (answer.finish !== 'done' && r?.translated)
    if (r && complete && usable(r)) rows.push(...rowOf(job, r, answer, pace, now()))
    // 断了的是没收到，写完了还没有它的才是写错了
    else failed.set(index, answer.finish === 'content' ? 'content' : answer.finish === 'cut' ? (globalThis.navigator?.onLine === false ? 'offline' : 'openrouter.busy') : 'explain.bad')
  })
  const issue = answer.finish === 'cut' ? 'truncated' : answer.finish === 'content' ? 'filtered' : reads.size < job.lines.length ? 'missing' : [...reads.values()].some((r) => !r.whole) ? 'invalid-response' : 'wrong-language'
  return { rows, failed, issue, cost: answer.cost }
}

/** 只补缺的那几个词，几句一起问。没有补到的就算了，不再问。返回变了的那几行 */
export const optionalWords = (...args: Parameters<typeof fillWords>): Promise<ExplainRow[]> => fallback(() => fillWords(...args), [], { area: 'explain', code: 'ai.optional', level: 'warning' })

/** 用户明确点了补词时，保留错误让画面显示。 */
export async function fillWords({ ask }: Pick<Making, 'ask'>, job: Job, rows: readonly ExplainRow[], pace: Pace): Promise<ExplainRow[]> {
  const wanted = rows.flatMap((row) => {
    const line = job.lines.find((l) => job.keyOf(l) === row.key)
    // 没有用上的新切法不算数：显示的是原来的词，要补的也是它们
    const missing = line ? missingWords(line, job.recut ? row : { ...row, recuts: [] }) : []
    return line && missing.length ? [{ row, line, missing }] : []
  })
  if (!wanted.length) return []
  const lines = wanted.map((w) => w.line)
  const count = wanted.reduce((n, w) => n + w.missing.length, 0)
  const answer = await ask(explainPrompt({ ...job, lines, only: wanted.map((w) => new Set(w.missing)) }), { pace, bookId: job.bookId, about: 60 * lines.length + count * 15 })
  const found = new Map(readExplained(answer.text, lines, job.lang).map((r) => [r.index, r.explained.words]))
  return wanted.map(({ row, line, missing }, n) => {
    const places = new Set(missing.map((i) => line.words[i]?.at.join()))
    const words = [...row.words, ...(found.get(n) ?? []).filter((w) => places.has(w.at.join()))]
    return { ...row, cost: row.cost + (answer.cost * missing.length) / count, words: words.sort((x, y) => x.at[0] - y.at[0]) }
  })
}
