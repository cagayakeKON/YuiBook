import type { Sentence } from '../../data/index.ts'
import type { Opened } from './store.ts'
import { wordsIn } from './study.ts'

/** 解释里选中的词，在正文里标出第几个词到第几个词。词组、句子结构里的一段，里面的每个词都标 */
export function markedWords(s: Sentence | undefined, open: Pick<Opened, 'word' | 'phrase' | 'span'> | null): [number, number] | null {
  if (!s || !open) return null
  if (open.word !== null) return [open.word, open.word]
  const at = open.span ?? s.phrases?.find((p) => p.at[0] === open.phrase)?.at
  if (!at) return null
  const inside = wordsIn(s, at)
  return inside.length ? [inside[0] as number, inside.at(-1) as number] : null
}
