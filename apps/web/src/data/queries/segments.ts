import type { Language } from '@yuibook/languages'
import type { TextMark, Word } from '@yuibook/shared'

/** 一段文字切成几截，标出其中要突出的。画面照着画，不拼 HTML */
export interface Segment {
  text: string
  mark?: boolean
}
interface Line {
  text: string
  words: Word[]
}

/** 句子切成词和词之间的标点。n 是第几个词 */
export function pieces(s: Line): { text: string; word?: Word; n?: number }[] {
  const out: { text: string; word?: Word; n?: number }[] = []
  let from = 0
  s.words.forEach((word, n) => {
    if (word.at[0] > from) out.push({ text: s.text.slice(from, word.at[0]) })
    out.push({ text: s.text.slice(word.at[0], word.at[1]), word, n })
    from = word.at[1]
  })
  if (from < s.text.length) out.push({ text: s.text.slice(from) })
  return out
}

/** 一段末尾从第几截起要连着走：至少三个字，最多六个。再短就会有“た。”单独占一行 */
export function tailFrom(texts: string[]): number {
  let n = texts.length
  let size = 0
  while (n > 0 && size < 3) {
    const more = size + (texts[n - 1]?.length ?? 0)
    if (more > 6) break
    size = more
    n--
  }
  return n
}

/**
 * 重新切过词的一句，段末哪几个字连着走：[从, 到)，照原来的切法算，最后一行才不会重新换行。
 * 原来怎么连见 tailFrom；末尾不到三个字时，前一个词最后两个字另外连着。
 */
export function heldIn(s: Line & { marks: readonly TextMark[] }, look: { show: boolean; lang: Language }): [number, number][] {
  const all = pieces(s)
  const cut = tailFrom(all.map((p) => p.text))
  const from = all.slice(0, cut).reduce((n, p) => n + p.text.length, 0)
  const held: [number, number][] = from < s.text.length ? [[from, s.text.length]] : []
  const before = all[cut - 1]
  const end = before?.word && s.text.length - from < 3 ? printed(before.text, from - before.text.length, s.marks, { show: look.show, reading: look.lang.readingAbove ? before.word.reading : undefined, lang: look.lang }).at(-1) : undefined
  return end && !end.image && !end.em && !end.ruby && end.text.length > 2 ? [[from - 2, from], ...held] : held
}
/** 几截连着的东西，夹在同一段 held 里面的放在一起 */
export function heldGroups<T extends { from: number; to: number }>(list: readonly T[], held: readonly (readonly [number, number])[]): { held: boolean; items: T[] }[] {
  const groups: { held: boolean; items: T[] }[] = []
  for (const it of list) {
    const last = groups.at(-1)
    if (last && held.some(([a, b]) => a < it.from && it.from < b)) {
      last.items.push(it)
      last.held = true
    } else groups.push({ held: held.some(([a, b]) => a <= it.from && it.to <= b), items: [it] })
  }
  return groups
}

/** 逐词对照的一格。word 是 null 的，是没有解释的字，例如英语的 the、it，单独放，不算进旁边那个词里 */
export interface GlossCell {
  word: Word | null
  n: number
  text: string
  before: string
  after: string
}
/** 逐词对照用：标点跟着旁边的词走，开引号跟后一个，其余跟前一个。没有解释的字自己一格，编号是负的 */
export function glosses(s: Line): GlossCell[] {
  if (!s.words.length) return []
  const out: GlossCell[] = []
  let lead = ''
  for (const p of pieces(s)) {
    if (p.word && p.n !== undefined) {
      out.push({ word: p.word, n: p.n, text: p.text, before: lead, after: '' })
      lead = ''
      continue
    }
    const opening = p.text.match(/[「『（―“‘]+$/)?.[0] ?? ''
    const all = p.text.slice(0, p.text.length - opening.length)
    const marks = all.match(/^[^\p{L}\p{N}]*/u)?.[0] ?? ''
    const rest = all.slice(marks.length).trim()
    const last = out.at(-1)
    if (last) last.after += marks
    else lead += marks
    if (rest) {
      out.push({ word: null, n: -1 - out.length, text: rest, before: lead, after: '' })
      lead = ''
    }
    lead += opening
  }
  const last = out.at(-1)
  if (last) last.after += lead
  return out
}

export function markWord(s: Line, lemma: string, reading?: string): Segment[] {
  return joined(pieces(s).map((p) => ({ text: p.text, mark: p.word?.lemma === lemma && (!reading || !p.word.lemmaReading || p.word.lemmaReading === reading) })))
}
export function markText(text: string, query: string): Segment[] {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (i < 0) return [{ text }]
  return [{ text: text.slice(0, i) }, { text: text.slice(i, i + query.length), mark: true }, { text: text.slice(i + query.length) }].filter((s) => s.text)
}
function joined(list: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const s of list) {
    const last = out.at(-1)
    if (last && !!last.mark === !!s.mark) last.text += s.text
    else out.push({ ...s })
  }
  return out
}
/** 从要突出的词前面一点开始，保证一行里一定看得到它 */
export function around(list: Segment[], space: '' | ' '): Segment[] {
  const at = list.findIndex((s) => s.mark)
  const keep = space ? 18 : 7
  const before = list
    .slice(0, at)
    .map((s) => s.text)
    .join('')
  if (at < 0 || before.length <= keep + 2) return list
  let lead = before.slice(-keep)
  if (space) lead = lead.slice(lead.indexOf(' ') + 1)
  return [{ text: `…${lead}` }, ...list.slice(at)]
}
/** 从一句里剪下一个词和它前后的几个字。cutBefore、cutAfter 是那一头还有字，是剪断的 */
export function cutting(text: string, [from, to]: Word['at'], space: '' | ' '): { before: string; text: string; after: string; cutBefore: boolean; cutAfter: boolean } {
  const near = space ? 16 : 5
  let start = Math.max(0, from - near)
  let end = Math.min(text.length, to + near)
  if (space) {
    // 不从单词中间剪。旁边的词太长，就只剩这个词自己
    if (start) start = (text.slice(start, from).indexOf(' ') + 1 || from - start) + start
    if (end < text.length) end = to + Math.max(0, text.slice(to, end).lastIndexOf(' '))
  } else {
    // 两个编码合成的一个字不剪开
    if (/[\udc00-\udfff]/.test(text[start] ?? '')) start--
    if (/[\udc00-\udfff]/.test(text[end] ?? '')) end++
  }
  return { before: text.slice(start, from), text: text.slice(from, to), after: text.slice(to, end), cutBefore: start > 0, cutAfter: end < text.length }
}
/** 书里的一处：哪一句的哪个词 */
export interface Spot {
  text: string
  word: Word
}
/** 这几个词里，书里写得和原形不一样的。写法相同的只要一处 */
export function spotsOf({ text }: { text: string }, words: readonly Word[]): Spot[] {
  const seen = new Set<string>()
  return words.flatMap((word) => {
    const written = text.slice(...word.at)
    if (written.toLowerCase() === word.lemma.toLowerCase() || seen.has(written)) return []
    seen.add(written)
    return [{ text, word }]
  })
}
/** 意思太长时只取第一个，放在单词下面 */
export function brief(meaning: string): string {
  return (
    meaning
      .replace(/（[^）]*）|\([^)]*\)/g, '')
      .split(/[，；、,;]/)[0]
      ?.trim() || meaning
  )
}
export const plain = (list: Segment[]): string => list.map((s) => s.text).join('')

/** 一截样子相同的字：上面的注音、强调、夹在字里的图 */
export interface Printed {
  text: string
  ruby?: string
  em?: boolean
  image?: string
}
const HAN = /[\p{Script=Han}々〆ヶ]/u
const large = (kana: string) => kana.replace(/[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
/** 词的读音里有没有包着书上印的那几处，没有就说明两边合不上，以书为准 */
function agrees(reading: string, printed: string[]): boolean {
  let from = 0
  return printed.every((p) => {
    const i = large(reading).indexOf(large(p), from)
    from = i + p.length
    return i >= 0
  })
}
/**
 * 一个词（或标点）照书上的样子切开。at 是它在句子里从第几个字开始。
 * 注音先用书里印的，没印的用词的读音补上。show 是要不要显示注音。
 */
export function printed(text: string, at: number, marks: readonly TextMark[], { show, reading, lang }: { show: boolean; reading?: string | undefined; lang: Language }): Printed[] {
  const mine = marks.filter((m) => m.at[0] < at + text.length && m.at[1] > at).map((m) => ({ type: m.type, value: m.value, from: Math.max(0, m.at[0] - at), to: Math.min(text.length, m.at[1] - at) }))
  const book = show ? mine.filter((m) => m.type === 'ruby' && m.value).sort((a, b) => a.from - b.from) : []
  const bare = [...text].some((c, i) => HAN.test(c) && !book.some((m) => i >= m.from && i < m.to))
  const whole =
    show &&
    reading &&
    bare &&
    agrees(
      reading,
      book.map((m) => m.value ?? ''),
    )
  const base: { from: number; to: number; ruby?: string }[] = []
  let from = 0
  const add = (to: number, ruby?: string) => {
    if (to > from) base.push({ from, to, ...(ruby ? { ruby } : {}) })
    from = Math.max(from, to)
  }
  if (whole) for (const p of lang.ruby(text, reading)) add(from + p.text.length, p.reading)
  else
    for (const m of book) {
      if (m.from < from) continue
      add(m.from)
      add(m.to, m.value)
    }
  add(text.length)
  const others = mine.filter((m) => m.type === 'em' || m.type === 'image')
  if (!others.length) return base.map(({ from: a, to: b, ruby }) => ({ text: text.slice(a, b), ...(ruby ? { ruby } : {}) }))
  return base.flatMap(({ from: a, to: b, ruby }): Printed[] => {
    const look = (i: number, j: number): Printed => {
      const on = others.filter((m) => m.from < j && m.to > i)
      const image = on.find((m) => m.type === 'image')?.value
      return { text: text.slice(i, j), ...(ruby ? { ruby } : {}), ...(on.some((m) => m.type === 'em') ? { em: true } : {}), ...(image ? { image } : {}) }
    }
    // 有注音的一截不能再切
    if (ruby) return [look(a, b)]
    const cuts = [...new Set([a, b, ...others.flatMap((m) => [m.from, m.to]).filter((x) => x > a && x < b)])].sort((x, y) => x - y)
    return cuts.slice(1).map((end, n) => look(cuts[n] as number, end))
  })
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
