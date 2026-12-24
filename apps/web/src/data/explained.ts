import { type Explained, isFunctionWord, type Piece, type Word } from '@yuibook/shared'

/**
 * 一句解释得怎样了：
 * yes 都有了（没有字的句子也算）；part 有译文，还缺几个词；refused 对方不肯回答；no 还没有问过，或者原文改过了。
 */
export type HowExplained = 'yes' | 'part' | 'refused' | 'no'

/** 有字，不只是标点 */
export const hasLetters = (text: string): boolean => /[\p{L}\p{N}]/u.test(text)
const inside = (a: readonly [number, number], b: readonly [number, number]) => b[0] <= a[0] && a[1] <= b[1]
/** 这个词在哪个词组里 */
export const phraseOf = (s: Pick<Piece, 'phrases'>, w: Pick<Word, 'at'>) => s.phrases?.find((p) => inside(w.at, p.at))
/** 要有意思、现在没有的词 */
export const unexplainedWords = (s: Pick<Piece, 'text' | 'words' | 'phrases'>): Word[] => s.words.filter((w) => !w.meaning && !isFunctionWord(w) && hasLetters(s.text.slice(...w.at)) && !phraseOf(s, w))

/** 把解释填进空着的地方。用户自己写的不动 */
export function fill(piece: Piece, by: Explained): Piece {
  const at = new Map(by.words.map((w) => [w.at.join(), w]))
  return {
    ...piece,
    translation: piece.translation || by.translation,
    structure: piece.structure || by.structure,
    grammar: piece.grammar.length ? piece.grammar : by.grammar,
    phrases: piece.phrases?.length ? piece.phrases : by.phrases,
    words: piece.words.map((w) => {
      const found = w.meaning ? undefined : at.get(w.at.join())
      return found ? { ...w, meaning: found.meaning, note: w.note || (found.note ?? '') } : w
    }),
  }
}
/** 填好以后看还缺不缺。asked 是问过了没有 */
export function howExplained(piece: Piece, asked: 'done' | 'refused' | null): HowExplained {
  if (!hasLetters(piece.text)) return 'yes'
  const whole = !!piece.translation && unexplainedWords(piece).length === 0
  if (whole) return 'yes'
  if (asked === 'refused') return 'refused'
  return asked && piece.translation ? 'part' : 'no'
}
/** 把现在看到的解释整个带走，不管是谁写的。没有译文的不算 */
export const carried = ({ translation, structure, words, phrases = [], grammar }: Piece): Explained | undefined => (translation ? { translation, structure, phrases, grammar, words: words.flatMap(({ at, meaning, note }) => (meaning ? [{ at, meaning, ...(note ? { note } : {}) }] : [])) } : undefined)
