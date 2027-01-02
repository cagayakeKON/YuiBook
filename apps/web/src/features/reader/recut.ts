import type { Sentence } from '../../data/index.ts'

type Cut = Pick<Sentence, 'id' | 'text'> & { words: readonly Pick<Sentence['words'][number], 'at'>[] }
export type Cuts = readonly (Cut | undefined)[]

/** 解释回来以后，一句里的词可能重新切过，个数变了。旧的第 n 个词，按它开头的那个字找现在是第几个。没有了是 null */
export function movedIn(old: Cuts, now: Cuts): (id: string, n: number) => number | null {
  const find = (list: Cuts, id: string) => list.find((s) => s?.id === id)
  return (id, n) => {
    const [before, after] = [find(old, id), find(now, id)]
    if (!before || !after || before.words === after.words || before.text !== after.text) return n
    const at = before.words[n]?.at[0]
    if (at === undefined) return n
    const index = after.words.findIndex((w) => w.at[0] <= at && at < w.at[1])
    return index < 0 ? null : index
  }
}
