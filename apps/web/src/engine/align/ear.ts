import { language } from '@yuibook/languages'
import { type Dictionary, type Listener, listener } from '@yuibook/languages/analyze'
import type { HeardPack } from '@yuibook/shared'
import type { ContentStore } from '../../data/content/index.ts'
import { type Asking, askingOf } from './ask.ts'
import { type HeardWord, locate, type Placed } from './locate.ts'
import { type Pause, timesOf } from './pauses.ts'
import { join, voiceOf } from './voice.ts'

export interface Placing {
  /** 有把握的有几句 */
  sure: number
  /** 这一段里最前面和最后面有把握的句子，各在第几秒 */
  points: [sentence: number, second: number][]
  /** 从头到尾都识别到了，可以定下来的章 */
  chapters: number[]
}
export interface Timed {
  /** 没有把握、也还没有问过的 */
  asks: Asking[]
  starts: Record<string, number>
  ends: Record<string, number>
}
/** 拿着一本书的原文听录音：给它识别好的一段一段，它说出每句在哪里。放在后台线程里，测试时直接用 */
export interface Ear {
  open(book: { id: string; sample: boolean; chapters: string[] }, lang: string, pieces: number): Promise<void>
  /** 第几段识别好了 */
  hear(index: number, piece: HeardPack): Promise<void>
  /** 问到的回答 */
  answer(answers: Record<string, boolean>): Promise<void>
  /** 把第几段，和它前后连着的都接起来，和全书比一遍 */
  place(index: number): Promise<Placing>
  /** 刚才比出来的一章 */
  chapter(index: number): Promise<Timed>
}
interface Run {
  placed: Placed[]
  words: HeardWord[]
  pauses: Pause[]
  asks: Map<number, Asking>
}
const cents = (n: number) => Math.round(n * 100) / 100

export function createEar(loadText: ContentStore['loadText'], dictionary: () => Promise<Dictionary>): Ear {
  let listens: Listener | null = null
  let lang = language('ja')
  let ids: string[] = []
  let texts: string[] = []
  let sounds: string[] = []
  let seconds: number[] = []
  let chapters: { from: number; to: number }[] = []
  let pieces: (HeardPack | undefined)[] = []
  const answers: Record<string, boolean> = Object.create(null)
  const runs = new Map<number, Run>()
  return {
    async open(book, code, count) {
      lang = language(code)
      const packs = await loadText(book, book.chapters)
      const own = await listener(code, dictionary)
      listens = own
      const all = packs.flatMap((p) => p.sentences)
      own.learn(all.map((s) => ({ text: s.text, ruby: (s.marks ?? []).flatMap((m) => (m.type === 'ruby' && m.value ? [{ at: m.at, value: m.value }] : [])) })))
      ids = all.map((s) => s.id)
      texts = all.map((s) => s.text)
      sounds = all.map((s) => own.read(s).text)
      seconds = texts.map(lang.seconds)
      let at = 0
      chapters = packs.map((p) => {
        const from = at
        at += p.sentences.length
        return { from, to: at }
      })
      pieces = Array.from({ length: count }, () => undefined)
    },
    async hear(index, piece) {
      pieces[index] = piece
    },
    async answer(more) {
      Object.assign(answers, more)
    },
    async place(index) {
      if (!listens) throw new Error('align.closed')
      let [a, b] = [index, index + 1]
      while (a > 0 && pieces[a - 1]) a--
      while (b < pieces.length && pieces[b]) b++
      const run = pieces.slice(a, b).filter((p) => p !== undefined)
      const words = join(run.map((p) => ({ from: p.from, to: p.to, words: p.words.map(([word, from, to]) => ({ word, from, to })) })))
      const { placed, covers } = locate(sounds, voiceOf(words, listens, lang.space), listens, { first: a === 0, last: b === pieces.length })
      const asks = new Map<number, Asking>()
      for (const [n, p] of placed.entries()) if (p.state === 'ask') asks.set(n, await askingOf(texts, n, words, p.words, { lang: lang.code, space: lang.space }))
      // 重叠的地方两段都有，只留自己管的
      const pauses = run.flatMap((p) => p.pauses.filter(([, end]) => end > p.from && end <= p.to))
      const found: Run = { placed, words, pauses, asks }
      const whole = chapters.flatMap((c, i) => (c.to > c.from && c.from >= covers[0] && c.to <= covers[1] ? [i] : []))
      for (const i of whole) runs.set(i, found)
      const sure = placed.flatMap((p, n) => (p.state === 'sure' ? [[n, p.from] as [number, number]] : []))
      return { sure: sure.length, points: sure.length ? [sure[0] as [number, number], sure.at(-1) as [number, number]] : [], chapters: whole }
    },
    async chapter(index) {
      const run = runs.get(index)
      const c = chapters[index]
      if (!run || !c) throw new Error('align.closed')
      const { placed, words, pauses, asks } = run
      const times = timesOf(placed, (n) => placed[n]?.state === 'sure' || answers[asks.get(n)?.key ?? ''] === true, words, pauses, seconds)
      const out: Timed = { asks: [], starts: {}, ends: {} }
      for (let n = c.from; n < c.to; n++) {
        const ask = asks.get(n)
        if (ask && answers[ask.key] === undefined) out.asks.push(ask)
        const [id = '', time] = [ids[n], times[n]]
        if (time && time.start !== null) out.starts[id] = cents(time.start)
        if (time && time.end !== null) out.ends[id] = cents(time.end)
      }
      return out
    },
  }
}
