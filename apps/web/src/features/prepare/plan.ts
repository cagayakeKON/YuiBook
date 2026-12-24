import { type Book, type Chapter, type Job, usesRecording } from '../../data/index.ts'
import { explainedIn, planExplain, readExplainJob } from '../../engine/explain/index.ts'
import { readSpeechJob, spokenIn, voiceOf } from '../../engine/speech/index.ts'

/** 提前准备的两样东西 */
export type Kind = 'explain' | 'speech'
export interface Need {
  left: number
  total: number
  /** 差的大约多少字 */
  letters: number
}
/** 窗口里的一章 */
export interface Row {
  chapter: Chapter
  explain: Need
  /** 有录音的章不用朗读，是 null */
  speech: Need | null
  /** 正在做、排着队、停着的 */
  jobs: Partial<Record<Kind, Job>>
}

/** 版权页这类只有几句的不列 */
const WORTH = 20
export const isWorth = (c: Chapter): boolean => c.count > 0 && (c.kind === 'body' || c.count >= WORTH)
/** 这一章正在做、排着队、停着的那件事 */
export function jobOf(jobs: Record<string, Job>, kind: Kind, book: Book, chapterId: string): Job | undefined {
  const read = kind === 'explain' ? readExplainJob : readSpeechJob
  return Object.values(jobs).find((j) => {
    const aim = j.kind === kind && j.state !== 'done' ? read(j.id) : null
    return aim?.bookId === book.id && aim.chapterId === chapterId && ('native' in aim ? aim.native === book.record.explainLang : aim.voice === voiceOf(book))
  })
}
/** 每章还差多少。again 是整章重新做，有的也算 */
export function rowsOf(book: Book, have: { explained: ReadonlySet<string>; spoken: ReadonlySet<string> }, jobs: Record<string, Job>, again: Kind | null = null): Row[] {
  const some = book.chapters.filter(isWorth)
  return (some.length ? some : book.chapters.filter((c) => c.count > 0)).map((chapter) => {
    const heard = usesRecording(book) && !!book.recording?.heard[chapter.index]
    const { count: total, characters } = chapter
    const left = again === 'speech' ? total : total - spokenIn(book, chapter, have.spoken)
    const row: Row = { chapter, explain: planExplain(book, chapter, have.explained, again === 'explain'), speech: heard ? null : { left, total, letters: Math.round((characters * left) / total) }, jobs: {} }
    for (const kind of ['explain', 'speech'] as const) {
      const job = jobOf(jobs, kind, book, chapter.id)
      if (job) row.jobs[kind] = job
    }
    return row
  })
}
/** 这一章里要做的是哪几样 */
export const todoIn = (row: Row, kinds: readonly Kind[]): Kind[] => (row.chapter.done ? kinds.filter((k) => !row.jobs[k] && (row[k]?.left ?? 0) > 0) : [])
/** 原文按章只数一次。收费工作量按每一项扣掉缓存、录音和已有任务。 */
export function workOf(rows: readonly Row[], kinds: readonly Kind[]) {
  const need = (kind: Kind) => addUp(rows.map((r) => (todoIn(r, kinds).includes(kind) ? r[kind] : null)))
  return { count: rows.reduce((n, row) => n + row.chapter.count, 0), explain: need('explain'), speech: need('speech') }
}
/** 念出来大约多少秒：按平均一句多长算 */
export const secondsOf = ({ lang }: Pick<Book, 'lang'>, { left, letters }: Need): number => (left ? left * lang.seconds(' '.repeat(Math.round(letters / left))) : 0)
/** 合起来 */
export const addUp = (needs: readonly (Need | null)[]): Need => needs.reduce<Need>((sum, n) => ({ left: sum.left + (n?.left ?? 0), total: sum.total + (n?.total ?? 0), letters: sum.letters + (n?.letters ?? 0) }), { left: 0, total: 0, letters: 0 })

type Costs = Record<Kind, number | null>
/** 一共多少美元。两样都要做时分开的也给出来。有一样不知道，总数也不知道 */
export function costOf({ explain, speech }: Costs): { total: number | null; parts: Record<Kind, number> | null } {
  if (explain === null || speech === null) return { total: null, parts: null }
  return { total: explain + speech, parts: explain && speech ? { explain, speech } : null }
}

/** 目录里的按钮是哪种样子。看的是解释 */
export function stateOf(book: Book, chapter: Chapter, have: ReadonlySet<string>, busy: boolean): { state: 'none' | 'some' | 'busy' | 'all'; done: number; total: number } {
  const { done, total } = explainedIn(book, chapter, have)
  return { state: busy ? 'busy' : done >= total ? 'all' : done ? 'some' : 'none', done, total }
}
