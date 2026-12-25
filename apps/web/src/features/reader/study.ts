import { isFunctionWord } from '@yuibook/shared'
import { hasLetters, type Sentence, wordText } from '../../data/index.ts'

/**
 * 手机上的单词表怎么排：挨着的两个都放得下半行，就并排；放不下的、剩下单独一个的，占满一行。
 * 顺序一直是原文里的顺序，不为了凑对把后面的提上来。电脑上排几栏由用户选，不用这个。
 */
export function pairUp(fits: readonly boolean[]): number[][] {
  const rows: number[][] = []
  for (let i = 0; i < fits.length; i++) {
    if (fits[i] && fits[i + 1]) rows.push([i, ++i])
    else rows.push([i])
  }
  return rows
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

/** 引号里的字中间常常省略一截：「女が…と云う」说的是两处 */
const GAP = /…+|\.{3,}|[〜～~]/
/** 中文、日语的说明里，英语原文常常不加引号，直接写在句子里 */
const LATIN = /[A-Za-z][A-Za-z’'-]*(?: [A-Za-z][A-Za-z’'-]*)*/g
/** 英语的说明里直接写着的日语。单独一个假名多半在说助词的用法，不算 */
const EAST = /[\u3040-\u30ff\u4e00-\u9fff々]{2,}|[\u4e00-\u9fff]/g
const countOf = (text: string, letter: RegExp) => text.match(letter)?.length ?? 0
/** 不在一个词的中间断开 */
const whole = (sentence: string, from: number, to: number) => !/[a-z]/i.test(sentence.slice(from, from + 1)) || !(/[a-z]/i.test(sentence[from - 1] ?? '') || /[a-z]/i.test(sentence[to] ?? ''))
/**
 * 句子结构的说明里提到了原句的哪几段，按原文的先后排。点一段，正文里就标出那几个字。
 * 和原句一字不差、只有一处的才算，说明里没有提到的不替它分。
 */
export function segmentsOf(structure: string, s: Sentence): [number, number][] {
  const latin = !/[\u3040-\u30ff\u4e00-\u9fff]/.test(s.text) && /[\u3040-\u30ff\u4e00-\u9fff]/.test(structure)
  const said = [...structure.matchAll(QUOTED)].map((m) => m[1] ?? m[2] ?? '')
  if (latin) said.push(...(structure.match(LATIN) ?? []))
  // 说明里字母比汉字、假名多，是用英语写的
  else if (countOf(structure, /[A-Za-z]/g) > countOf(structure, /[\u3040-\u30ff\u4e00-\u9fff]/g)) said.push(...(structure.match(EAST) ?? []))
  const found = new Map<string, [number, number]>()
  for (const part of said.flatMap((x) => x.split(GAP))) {
    // 英语引在句子外面时，开头的大小写、结尾的标点会和原句不一样
    const text = part.trim().replace(/^[，、,.;:]+|[，、。,.;:!?]+$/g, '')
    if (!hasLetters(text)) continue
    const [line, wanted] = [s.text.toLowerCase(), text.toLowerCase()]
    const at = line.indexOf(wanted)
    if (at < 0 || line.indexOf(wanted, at + 1) >= 0 || !whole(s.text, at, at + text.length)) continue
    found.set(`${at}-${at + text.length}`, [at, at + text.length])
  }
  // 整句都引了的，不是其中一段
  return [...found.values()].filter(([a, b]) => hasLetters(s.text.slice(0, a) + s.text.slice(b))).sort((x, y) => x[0] - y[0] || y[1] - x[1])
}

/** 一段字里有哪几个词，碰到一点就算 */
export const wordsIn = (s: Sentence, [from, to]: readonly [number, number]): number[] => s.words.flatMap((w, i) => (w.at[0] < to && w.at[1] > from ? [i] : []))
/** 把一段字往两边补成整个的词：「ている」补成「横たえている」 */
export function wholeWords(s: Sentence, at: readonly [number, number]): [number, number] {
  const all = wordsIn(s, at)
  const [first, last] = [s.words[all[0] ?? -1], s.words[all.at(-1) ?? -1]]
  return first && last ? [first.at[0], last.at[1]] : [at[0], at[1]]
}
/**
 * 一段里几个实词的意思，和它在句子里的作用。都是这一句已经有的解释，没有的就空着。
 * 以助词结尾的，作用就是那个助词的；不然看最后一个词是什么变形、什么词，tail 是要写它的叫法的词。
 */
export function glossOf(s: Sentence, at: readonly [number, number]): { meaning: string; role: string; tail: Tail | null } {
  const touched = wordsIn(s, at).flatMap((n) => s.words[n] ?? [])
  // 只碰到一半的词不算在里面：of sitting 的 of 属于前面的 tired of。整段都在一个词里面的，说的就是那个词
  const inside = touched.filter((x) => x.at[0] >= at[0] && x.at[1] <= at[1])
  const words = inside.length ? inside : touched
  const phrase = s.phrases?.find((p) => p.at[0] === at[0] && p.at[1] === at[1])
  const last = words.at(-1)
  const small = !!last && isFunctionWord(last)
  return {
    meaning: phrase?.meaning ?? words.flatMap((w) => (isFunctionWord(w) || !w.meaning ? [] : [w.meaning])).join(' · '),
    role: words.length > 1 && small ? last.meaning : '',
    tail: phrase ? 'phrase' : last && !small ? { word: last, alone: words.length === 1 } : null,
  }
}
/** 一段的最后一个词。alone 是这一段只有它 */
export type Tail = 'phrase' | { word: Sentence['words'][number]; alone: boolean }

/** 最多连着看这么几个词，再长就不是“这个助词前面的词”了 */
const NEAR = 3
/**
 * 助词单独写一个字看不出在说哪里，所以连着它管的那个词一起写：女は、枕に。英语的介词在前面，连着后面的词。
 * 中间隔着标点就不连。
 */
export function aroundParticle(s: Sentence, word: Sentence['words'][number], space: string): string {
  const n = s.words.findIndex((w) => w.at[0] === word.at[0])
  const step = space ? 1 : -1
  let edge = n
  for (let i = n + step; Math.abs(i - n) <= NEAR; i += step) {
    const [near, here] = [s.words[i], s.words[edge]]
    if (!near || !here) break
    const between = step > 0 ? s.text.slice(here.at[1], near.at[0]) : s.text.slice(near.at[1], here.at[0])
    if (between !== space || !hasLetters(wordText(s, near))) break
    edge = i
    if (!isFunctionWord(near)) break
  }
  // 一路都是助词，连不到一个实词，就只写它自己
  const other = s.words[edge]
  const from = other && !isFunctionWord(other) ? other : word
  return s.text.slice(Math.min(from.at[0], word.at[0]), Math.max(from.at[1], word.at[1]))
}

/** 译文正好两行时，从标点那里换行。按标点拆成几截，每一截带着自己后面的空格 */
export const clausesOf = (text: string): string[] => text.split(/(?<=[，。；：！？、](?![，。；：！？、」』”’）]))|(?<=[,;:.!?]["”’)]? )(?=\S)/).filter(Boolean)
