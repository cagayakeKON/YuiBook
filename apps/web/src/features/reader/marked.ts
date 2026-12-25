import type { Sentence } from '../../data/index.ts'
import type { Opened } from './store.ts'

/** 解释里选中的词，在正文里标出第几个词到第几个词。词组的每个词都标 */
export function markedWords(s: Sentence | undefined, open: Pick<Opened, 'word' | 'phrase'> | null): [number, number] | null {
  if (!s || !open) return null
  if (open.word !== null) return [open.word, open.word]
  const phrase = s.phrases?.find((p) => p.at[0] === open.phrase)
  if (!phrase) return null
  const inside = s.words.flatMap((w, i) => (w.at[0] >= phrase.at[0] && w.at[1] <= phrase.at[1] ? [i] : []))
  return inside.length ? [inside[0] as number, inside.at(-1) as number] : null
}
