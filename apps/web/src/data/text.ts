import type { Language } from '@yuibook/languages'
import type { Piece, Word } from '@yuibook/shared'
import type { Library } from './library.ts'

/** 分词，书里已经有解释的词把解释也带上 */
export function tokenize(text: string, lang: Language, library: Library): Word[] {
  return lang.words(text).map(([from, to]) => {
    const surface = text.slice(from, to)
    const known = library.find(lang.code, surface)?.places[0]?.word
    const plain: Word = { at: [from, to], lemma: surface, pos: 'X', meaning: '', note: '' }
    if (!known || known.pos === 'PART' || known.pos === 'AUX') return plain
    const { at: _at, note: _note, reading, ...rest } = known
    return { ...rest, at: [from, to], note: '', ...(surface.length === known.at[1] - known.at[0] && reading ? { reading } : {}) }
  })
}

/** 只改了几个字时，没改到的词保留原来的解释 */
export function retokenize(old: Piece, text: string, lang: Language, library: Library): Word[] {
  if (text === old.text) return old.words
  const a = old.text
  let head = 0
  let tail = 0
  while (head < a.length && head < text.length && a[head] === text[head]) head++
  while (tail < a.length - head && tail < text.length - head && a.at(-1 - tail) === text.at(-1 - tail)) tail++
  const shift = text.length - a.length
  const before = old.words.filter((w) => w.at[1] <= head)
  const after = old.words.filter((w) => w.at[0] >= a.length - tail).map((w) => ({ ...w, at: [w.at[0] + shift, w.at[1] + shift] as [number, number] }))
  const from = before.at(-1)?.at[1] ?? 0
  const to = after[0]?.at[0] ?? text.length
  const middle = tokenize(text.slice(from, to), lang, library).map((w) => ({ ...w, at: [w.at[0] + from, w.at[1] + from] as [number, number] }))
  return [...before, ...middle, ...after]
}

export const emptyPiece = (id: string, text: string, words: Word[]): Piece => ({ id, text, translation: '', structure: '', words, grammar: [] })

/** 改全文时，把文字读成一句句 */
export function readPlainText(text: string, lang: Language, library: Library): { paragraph: number; text: string; words: Word[] }[] {
  let paragraph = 0
  return text.split(/\r?\n+/).flatMap((line) => {
    const found = lang.sentences(line.trim())
    if (found.length) paragraph++
    return found.map((s) => ({ paragraph, text: s, words: tokenize(s, lang, library) }))
  })
}
/** 一本书现在的全文，段落之间换行 */
export const fullText = (book: { lang: Language; sentences: readonly ({ text: string; opens: boolean } | undefined)[] }): string => book.sentences.map((s, i) => (s ? (i ? (s.opens ? '\n' : book.lang.space) : '') + s.text : '')).join('')
/** 书名和章节名、作者写在同一行时，中间空一格 */
export const joinTitle = (...parts: string[]): string => parts.filter(Boolean).join('　')
