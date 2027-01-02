import { type Book, explainKey, type Sentence, useSettings } from '../../data/index.ts'
import type { Job } from './make.ts'
import type { Line, Name } from './prompt.ts'

/** 只给 AI 看的前后几句 */
const BEFORE = 10
const AFTER = 2

/** 送去的是分词原来的结果，只带着用户自己写的。AI 换过原形、重新切过的，重新解释时才会再指出来 */
export const lineIn = ({ id, text, tokenHash, words, cut, marks }: Sentence): Line => {
  const ruby = marks.flatMap((m) => (m.type === 'ruby' ? [m.at] : []))
  return { id, text, tokenHash, words: cut ?? words, ...(ruby.length && { ruby }) }
}
/** 问这几句时要带上的：前后几句、人名、存在哪里。几句要按书里的顺序 */
export function jobIn(book: Book, list: readonly Sentence[], names: readonly Name[]): Job {
  const [first, last] = [list[0]?.index ?? 0, list.at(-1)?.index ?? 0]
  const texts = (from: number, to: number) => book.sentences.slice(Math.max(0, from), to).flatMap((s) => (s && s.explained !== 'refused' ? [s.text] : []))
  const native = book.record.explainLang
  return {
    bookId: book.id,
    lang: book.lang.code,
    native,
    title: book.title,
    author: book.author,
    before: texts(first - BEFORE, first),
    after: texts(last + 1, last + 1 + AFTER),
    names,
    lines: list.map(lineIn),
    recut: useSettings.getState().recut,
    keyOf: (l) => explainKey(book.id, native, l),
  }
}
/** 不带前后文。被拒绝时可能是前后哪一句惹的，去掉再问才知道是不是它自己 */
export const bare = (job: Job): Job => ({ ...job, before: [], after: [] })
/** 要找人名的那些文字 */
export const wholeText = (job: Pick<Job, 'before' | 'after' | 'lines'>): string => [...job.before, ...job.lines.map((l) => l.text), ...job.after].join('\n')
