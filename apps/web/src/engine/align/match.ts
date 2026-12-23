import type { LyricLine } from './lrc.ts'

/** 原文的一句。picture：它前面有整页的插图 */
export interface SourceSentence {
  id: string
  text: string
  picture: boolean
}
export interface Matched {
  /** 每句从第几秒开始。推不出来的句子没有 */
  starts: Record<string, number>
  /** 后面接着一段原文里没有的声音时，这一句到第几秒结束 */
  ends: Record<string, number>
  /** 有字的行数，和其中放不准位置的 */
  lines: number
  unsure: number
  /** 印在插图里的字：有几处，一共几行 */
  pictures: { places: number; lines: number }
}
/** 有问题的一行：原文里没有，顺序不一样，或者时间比前一行早 */
export interface BadLine {
  n: number
  text: string
  why: 'missing' | 'order' | 'time'
}
export type LyricProblem = { code: 'empty' } | { code: 'different' } | { code: 'longer'; lyrics: number; recording: number } | { code: 'lines'; lines: BadLine[] }

/** 比之前统一写法：全角半角、弯引号和直引号、长短横线、大小写，去掉空格。只统一念起来一样的，字不同就是不同 */
const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[‘’‚‛′`]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[-‐‑‒–—―−]+/g, '-')
    .toLowerCase()

/** 从开头到某个位置为止，最好的结果有多好、有几种做法。几种做法只用来看是不是唯一，所以取余数就够 */
const MANY = 67108859
function best(size: number) {
  const weight = new Float64Array(size + 1)
  const ways = new Int32Array(size + 1)
  return {
    upTo(at: number): [number, number] {
      let w = 0
      // 一行都不放，也是一种做法
      let n = 1
      for (let i = at; i > 0; i -= i & -i) {
        const x = weight[i] ?? 0
        if (x > w) [w, n] = [x, ways[i] ?? 0]
        else if (x === w && x > 0) n = (n + (ways[i] ?? 0)) % MANY
      }
      return [w, n]
    },
    add(at: number, w: number, n: number) {
      for (let i = at; i <= size; i += i & -i) {
        const x = weight[i] ?? 0
        if (w > x) {
          weight[i] = w
          ways[i] = n
        } else if (w === x) ways[i] = ((ways[i] ?? 0) + n) % MANY
      }
    },
  }
}

interface Spot {
  line: number
  from: number
  to: number
}
/** 短句到处都有，找到这么多处就不再找 */
const MOST_SPOTS = 1_000_000
/** 比这更短的行，要从一句话的开头到结尾才算，免得一个人名配到别的句子里面去 */
const LONG = 12
const LETTER = /[\p{L}\p{N}]/u
/** 每一行在原文里能放的地方 */
function spotsOf(texts: readonly string[], source: string, heads: ReadonlySet<number>): Spot[] {
  const out: Spot[] = []
  const known = new Map<string, number[]>()
  const cut = (at: number) => heads.has(at) || !LETTER.test(source[at - 1] ?? '') || !LETTER.test(source[at] ?? '')
  texts.forEach((text, line) => {
    if (!text || out.length > MOST_SPOTS) return
    let places = known.get(text)
    if (!places) {
      places = []
      for (let i = source.indexOf(text); i >= 0; i = source.indexOf(text, i + 1)) places.push(i)
      known.set(text, places)
    }
    const before = texts[line - 1] || null
    const after = texts[line + 1] || null
    for (const from of places) {
      const to = from + text.length
      // 有的歌词按长短断行，断在句子中间。这时它紧挨着前一行或后一行
      const joined = () => (before !== null && source.endsWith(before, from)) || (after !== null && source.startsWith(after, to))
      if (text.length >= LONG || (cut(from) && cut(to)) || joined()) out.push({ line, from, to })
    }
  })
  return out
}
type Place = number | 'unsure' | 'missing'
/** 对上一个字算这么多分，紧挨着前一行再加一分。所以先比对上多少字，一样多时才看连不连着 */
const LETTER_SCORE = 8192
/**
 * 按顺序给每一行找位置，让对上的字最多。
 * 所有最好的做法都把它放在同一个地方，才算找到；放哪里都一样好的，不猜。
 */
function placesOf(texts: readonly string[], source: string, heads: ReadonlySet<number>): Place[] {
  const spots = spotsOf(texts, source, heads)
  const worth = (s: Spot) => (s.to - s.from) * LETTER_SCORE
  /** 走一遍：每个位置前面（或后面）最好能有多少分。near 是离走过来那一边近的一头，从 1 开始数 */
  const sweep = (order: Spot[], near: (s: Spot) => number, far: (s: Spot) => number) => {
    const tree = best(source.length + 1)
    const found = new Map<Spot, [number, number]>()
    let last = { line: Number.NaN, ends: new Map<number, [number, number]>() }
    for (let i = 0; i < order.length; ) {
      const line = order[i]?.line ?? 0
      let end = i
      while (order[end]?.line === line) end++
      const group = order.slice(i, end)
      const ends = new Map<number, [number, number]>()
      for (const s of group) {
        const [w, n] = tree.upTo(near(s))
        const joined = Math.abs(last.line - line) === 1 ? last.ends.get(near(s)) : undefined
        const better = joined ? joined[0] + 1 : -1
        found.set(s, joined && better >= w ? [better, better === w ? (n + joined[1]) % MANY : joined[1]] : [w, n])
      }
      for (const s of group) {
        const [w, n] = found.get(s) ?? [0, 1]
        tree.add(far(s), w + worth(s), n)
        ends.set(far(s), [w + worth(s), n])
      }
      last = { line, ends }
      i = end
    }
    return { found, all: tree.upTo(source.length + 1) }
  }
  const size = source.length + 1
  const ahead = sweep(
    spots,
    (s) => s.from + 1,
    (s) => s.to + 1,
  )
  const behind = sweep(
    spots.toReversed(),
    (s) => size - s.to,
    (s) => size - s.from,
  )
  const [most, ways] = ahead.all
  const out: Place[] = texts.map(() => 'missing')
  for (const s of spots) {
    const [w1, n1] = ahead.found.get(s) ?? [0, 0]
    const [w2, n2] = behind.found.get(s) ?? [0, 0]
    if (w1 + w2 + worth(s) !== most) continue
    out[s.line] = (n1 * n2) % MANY === ways ? s.from : 'unsure'
  }
  return out
}
/** 这几行是不是和原文的这一段差不多：连着的两个字，有一半以上都在里面 */
function alike(texts: string[], passage: string): boolean {
  let pairs = 0
  let found = 0
  for (const t of texts)
    for (let i = 0; i + 1 < t.length; i++) {
      pairs++
      if (passage.includes(t.slice(i, i + 2))) found++
    }
  return found * 2 >= pairs
}

/** 时间倒退，或者比录音还长 */
export function timeProblem(lines: readonly LyricLine[], duration: number | null): LyricProblem | null {
  const early = lines.filter((l, i) => l.at < (lines[i - 1]?.at ?? 0)).map((l): BadLine => ({ n: l.n, text: l.text, why: 'time' }))
  if (early.length) return { code: 'lines', lines: early }
  const last = lines.at(-1)?.at ?? 0
  return duration !== null && last > duration + 1 ? { code: 'longer', lyrics: last, recording: duration } : null
}

/** 歌词按顺序对回原文。每一行都要在原文里；只有印在插图里的字可以例外 */
export function matchLyrics(lines: readonly LyricLine[], sentences: readonly SourceSentence[], duration: number | null): Matched | LyricProblem {
  const texts = lines.map((l) => plain(l.text))
  const total = texts.filter(Boolean).length
  if (!total) return { code: 'empty' }

  /** 第几句从第几个字开始。最后多一个，是全书的结尾 */
  const heads = [0]
  let source = ''
  for (const s of sentences) {
    source += plain(s.text)
    heads.push(source.length)
  }
  const places = placesOf(texts, source, new Set(heads))
  const end = (i: number) => (places[i] as number) + (texts[i]?.length ?? 0)
  const lettersOf = (wanted: (p: Place) => boolean) => texts.reduce((n, t, i) => n + (wanted(places[i] ?? 'missing') ? t.length : 0), 0)
  if (lettersOf((p) => p !== 'missing') < lettersOf(() => true) / 2) return { code: 'different' }
  const wrong = timeProblem(lines, duration)
  if (wrong) return wrong

  // 夹在两行对上的中间、没有对上的那一片：是插图里的字，还是真的不一样
  const bad: BadLine[] = []
  const pictures = { places: 0, lines: 0 }
  const drawn = new Set<number>()
  const settled = [-1, ...texts.flatMap((_, i) => (typeof places[i] === 'number' ? [i] : [])), texts.length]
  settled.slice(1).forEach((to, k) => {
    const from = settled[k] ?? -1
    const lost: number[] = []
    for (let i = from + 1; i < to; i++) if (texts[i] && places[i] === 'missing') lost.push(i)
    if (!lost.length) return
    const left = from < 0 ? 0 : end(from)
    const right = to < texts.length ? (places[to] as number) : source.length
    const here = sentences.some((s, i) => s.picture && (heads[i] ?? 0) >= left && (heads[i] ?? 0) <= right)
    // 和这里的原文差不多，就不是插图里的字，是有几个字不一样
    const textOf = (i: number) => texts[i] ?? ''
    if (here && !alike(lost.map(textOf), source.slice(left, right))) {
      pictures.places++
      pictures.lines += lost.length
      for (const i of lost) drawn.add(i)
    } else for (const i of lost) bad.push({ n: lines[i]?.n ?? 0, text: lines[i]?.text ?? '', why: source.includes(textOf(i)) ? 'order' : 'missing' })
  })
  if (bad.length) return { code: 'lines', lines: bad }

  const starts: Record<string, number> = {}
  const ends: Record<string, number> = {}
  const sentenceAt = new Map(sentences.flatMap((s, i) => (heads[i] === heads[i + 1] ? [] : [[heads[i], s.id] as const])))
  let open: { id: string; at: number } | null = null
  lines.forEach(({ at }, i) => {
    const place = places[i]
    if (!texts[i] || drawn.has(i)) {
      // 前一句到这里为止
      if (open && at > open.at) ends[open.id] = at
      open = null
      return
    }
    const id = typeof place === 'number' ? sentenceAt.get(place) : undefined
    if (id === undefined) return
    starts[id] = at
    open = { id, at }
  })
  return { starts, ends, lines: total, unsure: places.filter((p) => p === 'unsure').length, pictures }
}
