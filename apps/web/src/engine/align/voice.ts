import type { Listener } from '@yuibook/languages/analyze'
import type { HeardWord, Voice } from './locate.ts'

/** 识别好的一段。前后各多带了几秒，和隔壁的重叠 */
export interface HeardPiece {
  /** 它自己管的是从第几秒到第几秒，不算多带的 */
  from: number
  to: number
  words: readonly HeardWord[]
}

/** 在两段重叠的地方找一个两边都没有切断词的时刻，从那里接起来 */
function seam(left: HeardPiece, right: HeardPiece, at: number): number {
  const [first, last] = [right.words[0], left.words.at(-1)]
  // 有一边什么都没有听到，另一边听到的全留下
  if (!first) return Number.POSITIVE_INFINITY
  if (!last) return -1
  const [start, end] = [first.from, last.to]
  const near = [...left.words, ...right.words].filter((w) => w.to > start - 1 && w.from < end + 1)
  const free = (t: number) => !near.some((w) => w.from < t - 0.001 && w.to > t + 0.001)
  const cuts = [at, ...near.flatMap((w) => [w.from, w.to])].filter((t) => t >= Math.min(start, at) && t <= Math.max(end, at) && free(t))
  return cuts.reduce((best, t) => (Math.abs(t - at) < Math.abs(best - at) ? t : best), cuts[0] ?? at)
}
/** 挨着的几段接成一串词，重叠的地方只留一份 */
export function join(pieces: readonly HeardPiece[]): HeardWord[] {
  const cuts = pieces.slice(1).map((p, i) => seam(pieces[i] as HeardPiece, p, p.from))
  return pieces.flatMap((p, i) => {
    const [from, to] = [cuts[i - 1] ?? -1, cuts[i] ?? Number.POSITIVE_INFINITY]
    return p.words.filter((w) => {
      const middle = (w.from + w.to) / 2
      return middle >= from && middle < to
    })
  })
}

/** 停这么久就断开，分成一小段一小段去查读音 */
const PAUSE = 1
const MOST = 400
/** 把识别出的词变成音。一个词可能只有半个字，所以接起来再查读音 */
export function voiceOf(words: readonly HeardWord[], { hear }: Listener, space: string): Voice {
  let sounds = ''
  const word: number[] = []
  for (let i = 0; i < words.length; ) {
    let to = i + 1
    while (to < words.length && to - i < MOST && (words[to] as HeardWord).from - (words[to - 1] as HeardWord).to < PAUSE) to++
    let text = ''
    const owner: number[] = []
    for (let k = i; k < to; k++) {
      if (text) text += space
      while (owner.length < text.length) owner.push(k)
      text += (words[k] as HeardWord).word
      while (owner.length < text.length) owner.push(k)
    }
    const said = hear(text)
    sounds += said.text
    for (const at of said.from) word.push(owner[at] ?? i)
    i = to
  }
  return { words, sounds, word }
}
