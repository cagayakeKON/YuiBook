import { type FavoriteView, markText, markWord, patternAt, type Segment } from '../../data/index.ts'

/**
 * 原句里标出这一条是哪几个字，变了形的也标得到。
 * 换过解释语言的书，存着的那一行没有标，原文没有改过就照书里拆好的词再找一次。
 */
export function markedLine(v: FavoriteView): Segment[] {
  if (v.kind === 'sentence') return [{ text: v.sentence }]
  if (v.kind === 'grammar') {
    const at = patternAt(v.text, v.sentence)
    return at ? [{ text: v.sentence.slice(0, at[0]) }, { text: v.sentence.slice(...at), mark: true }, { text: v.sentence.slice(at[1]) }].filter((s) => s.text) : [{ text: v.sentence }]
  }
  if (v.line.some((s) => s.mark)) return v.line
  const now = v.place?.book.sentences[v.place.index]
  const again = now?.text === v.sentence ? markWord(now, v.text, v.reading) : []
  return again.some((s) => s.mark) ? again : markText(v.sentence, v.text)
}
