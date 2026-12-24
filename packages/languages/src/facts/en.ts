import type { WordFacts, WordInBook } from '../types.ts'
import type { WordTable } from './table.ts'

/** 表里分开写念法的：v 动词，n 名词，a 形容词和副词 */
const KINDS: Record<string, string> = { VERB: 'v', NOUN: 'n', ADJ: 'a', ADV: 'a' }

/** 音标，美国音。record 这类名词、动词念法不同的，按词性挑；分不清的不说 */
export function englishFacts({ lemma, reading, pos }: WordInBook, table: WordTable | null): WordFacts {
  if (reading) return {}
  const rows = table?.find(lemma.toLowerCase().replaceAll('’', "'")) ?? []
  const letter = KINDS[pos]
  const found = rows.find((r) => (r.kinds ? letter && r.kinds.split(' ').includes(letter) : true))
  return found ? { reading: `/${found.reading}/` } : {}
}
