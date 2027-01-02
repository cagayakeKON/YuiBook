import type { Language } from '@yuibook/languages'
import { type Piece, tokenHashOf, type Word } from '@yuibook/shared'
import type { Library } from './library.ts'

/** 分词。书里别处有这个词的，读音、原形、词性跟着它；意思不带，换一句就可能不一样 */
export function tokenize(text: string, lang: Language, library: Library): Word[] {
  return lang.words(text).map(([from, to]) => {
    const surface = text.slice(from, to)
    // 改写正文时借用别句的原始分词，不能把已显示的 AI 纠正写进新句。AI 重新切出来的没有原始分词，看下一处。
    let known: Word | undefined
    for (const { book, index, word } of library.find(lang.code, surface)?.places ?? []) {
      const raw = book.sentences[index]?.cut
      known = raw ? raw.find((w) => w.at.join() === word.at.join()) : word
      if (known) break
    }
    const plain: Word = { at: [from, to], lemma: surface, pos: 'X', meaning: '', note: '' }
    if (!known || known.pos === 'PART' || known.pos === 'AUX') return plain
    const { at: _at, meaning: _meaning, note: _note, overrides: _overrides, reading, ...rest } = known
    return { ...rest, at: [from, to], meaning: '', note: '', ...(surface.length === known.at[1] - known.at[0] && reading ? { reading } : {}) }
  })
}

/** 只改了几个字时，没改到的词照旧，用户写的意思也还在 */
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

export const emptyPiece = (id: string, text: string, words: Word[]): Piece => ({ id, text, tokenHash: tokenHashOf(words), translation: '', structure: '', words, grammar: [] })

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
