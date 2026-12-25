import type { Language } from '@yuibook/languages'
import { type Sentence, wordText } from '../../data/index.ts'

/**
 * 单词表怎么排：挨着的两个都放得下半行，就并排；放不下的、剩下单独一个的，占满一行。
 * 顺序一直是原文里的顺序，不为了凑对把后面的提上来。
 */
export function pairUp(fits: readonly boolean[]): number[][] {
  const rows: number[][] = []
  for (let i = 0; i < fits.length; i++) {
    if (fits[i] && fits[i + 1]) rows.push([i, ++i])
    else rows.push([i])
  }
  return rows
}

/** 一格里几样东西各自不换行时有多宽 */
export interface Natural {
  reading: number
  lemma: number
  meaning: number
  /** 最下面一行：词性、重音这些 */
  line: number
}
/** 半行；整行，意思写在旁边；整行，意思写在下面 */
export type Shape = 'half' | 'row' | 'flow'
export interface Room {
  /** 整行能写字的宽度，和两栏之间的空 */
  width: number
  gap: number
  /** 一格左右两边的空加起来 */
  pad: number
  /** 原形和意思之间的空 */
  apart: number
  /** 右上角的喇叭、右下角的两个按钮，各要从字那里让出多少 */
  sound: number
  actions: number
  /** 一个字多宽 */
  em: number
  /** 读音写在原形上面，喇叭在读音那一行。写在下面的，喇叭和意思在同一行，意思旁边有两行的高度 */
  above: boolean
}
/** 原形占到这么多，就不再让别的格子跟着它把意思往右推 */
const HEAD = 0.56
/** 意思在旁边最多写两行，再多就写到下面去。换行时行尾总会空一点 */
const BESIDE = 1.85
/** 旁边至少有几个字宽，才分成两行写 */
const WRAP = 5
/**
 * 每一格怎么排。只按量到的宽度算：选中一格时右下角要出现两个按钮，位置现在就留好，到时候哪里都不动。
 * head 是意思从哪里写起，几格对齐。
 */
export function arrange(cells: readonly Natural[], { width, gap, pad, apart, sound, actions, em, above }: Room): { head: number; shapes: Shape[] } {
  const half = (width - gap) / 2 - pad
  const full = width - pad
  /** 意思左边那几样有多宽 */
  const left = (c: Natural) => (above ? c.lemma : Math.max(c.lemma, c.reading))
  const head = Math.ceil(Math.max(em * 3, ...cells.map(left).filter((w) => w <= half * HEAD)))
  const beside = (c: Natural, width: number) => width - Math.max(head, left(c)) - apart - (above ? 0 : sound)
  const fits = (c: Natural) => {
    const room = beside(c, half)
    return (!above || c.reading + sound <= half) && c.line + actions <= half && c.meaning <= room * (!above && room >= em * WRAP ? BESIDE : 1)
  }
  const shapes = pairUp(cells.map(fits)).flatMap((row): Shape[] => {
    if (row.length > 1) return ['half', 'half']
    const c = cells[row[0] as number] as Natural
    const room = beside(c, full)
    return [c.reading + sound <= full && left(c) <= full * HEAD && room > 0 && c.meaning <= room * BESIDE ? 'row' : 'flow']
  })
  return { head, shapes }
}

const SENTENCE_END = /[。！？!?\n]|\.(?=\s|$)/
/** 断开以后读起来还是一截完整的话的地方 */
const PHRASE = /(?<=[，、；：。！？,;:→])\s*|(?<=\s→\s)/
/** 收起来时最多写这么宽，按全角字算。再长就停在一个完整的短句后面 */
const LEAD = 34

export interface Lead {
  phrases: string[]
  /** 后面还有 */
  more: boolean
}
/** 句子结构常常是几句自由写的话。收起来时写第一句，太长就停在标点那里，不从词的中间切开 */
export function leadOf(text: string, width: Language['width']): Lead {
  const all = text.trim()
  const end = all.search(SENTENCE_END)
  const first = end < 0 ? all : all.slice(0, end)
  const pieces = first.split(PHRASE).filter(Boolean)
  const phrases: string[] = []
  let used = 0
  for (const p of pieces) {
    if (phrases.length && used + width(p) > LEAD) break
    phrases.push(p)
    used += width(p)
  }
  const cut = phrases.length < pieces.length
  // 停在标点后面时，不留一个孤零零的逗号
  if (cut) phrases.push(`${(phrases.pop() ?? '').replace(/[，、；：,;:]\s*$/, '')}…`)
  return { phrases, more: cut || (end >= 0 && all.slice(end + 1).trim() !== '') }
}

const KANA = /[\u3040-\u30ff]/
/** 例句后面常常直接接着译文，中间没有标记。看得准才分成两行，看不准就照原样写成一段 */
export function exampleOf(example: string, lang: string, native: string): { source: string; translation: string } {
  const text = example.trim()
  const end = lang === 'ja' ? text.search(/[。！？](?![。！？」』）])/) : text.search(/[.!?](?=\s)/)
  const source = text.slice(0, end + 1)
  const translation = end < 0 ? '' : text.slice(end + 1).trim()
  // 后面还是同一种文字时，可能只是例句的第二句
  const mixed = lang === 'ja' ? native !== 'ja' && KANA.test(translation) : native !== lang && /^[\x20-\x7e’‘“”–—…]*$/.test(translation)
  return translation && !mixed ? { source, translation } : { source: text, translation: '' }
}

interface Cited {
  text: string
  /** 引的是原句里的字，从第几个字符到第几个字符 */
  at?: [number, number]
}
const QUOTED = /「([^」]+)」|“([^”]+)”/g
/** 解释里用引号引出来的字，和原句一字不差、又只出现一次，才算是在说那几个字 */
export function citations(text: string, sentence: string): Cited[] {
  const out: Cited[] = []
  let from = 0
  for (const m of text.matchAll(QUOTED)) {
    const inside = m[1] ?? m[2] ?? ''
    const at = sentence.indexOf(inside)
    if (at < 0 || sentence.indexOf(inside, at + 1) >= 0) continue
    const start = m.index + 1
    if (start > from) out.push({ text: text.slice(from, start) })
    out.push({ text: inside, at: [at, at + inside.length] })
    from = start + inside.length
  }
  if (from < text.length) out.push({ text: text.slice(from) })
  return out
}

/**
 * 语法的名字里写出来的字，在原句的哪里。例如「〜ている」是「横たえている」的最后三个字。
 * 至少两个字、只出现一次才认；写成几种样子的、中间隔着别的词的，都不猜。
 */
export function patternAt(title: string, sentence: string): [number, number] | null {
  const bare = title.replace(/[（(][^）)]*[）)]/g, '').trim()
  if (/[／/…]/.test(bare)) return null
  const parts = bare.split(/[〜～~]/).filter((p) => p.trim())
  const core = parts.length === 1 ? (parts[0] ?? '').trim() : ''
  if (core.length < 2) return null
  const at = sentence.indexOf(core)
  if (at < 0 || sentence.indexOf(core, at + 1) >= 0) return null
  // 字母的语言要是整个的词
  if (/^[a-z]/i.test(core) && (/[a-z]/i.test(sentence[at - 1] ?? '') || /[a-z]/i.test(sentence[at + core.length] ?? ''))) return null
  return [at, at + core.length]
}

/** 原句的一段拆成词，每一截知道自己属于哪个词 */
export function wordsWithin(s: Sentence, [from, to]: readonly [number, number]): { text: string; word: Sentence['words'][number] | null }[] {
  const out: { text: string; word: Sentence['words'][number] | null }[] = []
  let at = from
  for (const word of s.words) {
    const [a, b] = [Math.max(from, word.at[0]), Math.min(to, word.at[1])]
    if (a >= b) continue
    if (a > at) out.push({ text: s.text.slice(at, a), word: null })
    out.push({ text: a === word.at[0] && b === word.at[1] ? wordText(s, word) : s.text.slice(a, b), word })
    at = b
  }
  if (at < to) out.push({ text: s.text.slice(at, to), word: null })
  return out
}
