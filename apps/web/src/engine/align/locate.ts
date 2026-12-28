/**
 * 全书比对：原文和识别结果都已经变成音，从头到尾按顺序比一遍，给每句找出它在录音的哪里。
 * 只计算，不联网。门槛是用两卷真的有声书试出来的，见 document/04-音频与后台任务/有声书对齐.md。
 */
export interface HeardWord {
  word: string
  /** 在录音里从第几秒到第几秒 */
  from: number
  to: number
}
/** 连着的一段识别结果 */
export interface Voice {
  words: readonly HeardWord[]
  /** 所有的音，和每个音属于第几个词 */
  sounds: string
  word: readonly number[]
}
export interface Rules {
  anchor: number
  enough: number
}
/** sure 本机就能定下；ask 有个地方，但是没把握；none 录音里没有 */
export type Placed = { state: 'none' } | Found
interface Found {
  state: 'sure' | 'ask'
  from: number
  to: number
  /** 第几个词到第几个词（不含） */
  words: [number, number]
  like: number
}
export interface Located {
  placed: Placed[]
  /** 这段录音读的是原文的第几句到第几句（不含），两头都读全了 */
  covers: [number, number]
}

/** 两段都不长时直接细比。再大就先找更短的锚点 */
const CELLS = 4_000_000
type Pair = [text: number, sound: number]

/** 两边都只出现一次的 size 个音，取顺序一致的最长一串 */
export function anchors(text: string, sound: string, size: number): Pair[] {
  const once = (s: string) => {
    const at = new Map<string, number>()
    for (let i = 0; i + size <= s.length; i++) {
      const gram = s.slice(i, i + size)
      at.set(gram, at.has(gram) ? -1 : i)
    }
    return at
  }
  const there = once(sound)
  const pairs: Pair[] = []
  for (const [gram, i] of once(text)) {
    const j = i < 0 ? -1 : (there.get(gram) ?? -1)
    if (j >= 0) pairs.push([i, j])
  }
  pairs.sort((a, b) => a[0] - b[0])
  // 最长的一串递增
  const ends: number[] = []
  const before: number[] = []
  pairs.forEach(([, j], k) => {
    let lo = 0
    let hi = ends.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((pairs[ends[mid] as number] as Pair)[1] < j) lo = mid + 1
      else hi = mid
    }
    before.push(lo ? (ends[lo - 1] as number) : -1)
    ends[lo] = k
  })
  const chain: Pair[] = []
  for (let k = ends.at(-1) ?? -1; k >= 0; k = before[k] as number) chain.push(pairs[k] as Pair)
  return chain.reverse()
}

/** 逐个比，差得最少的一种排法。给出原文的每个音对着哪个音 */
function compare(text: string, sound: string, put: (i: number, j: number) => void): void {
  const [n, m] = [text.length, sound.length]
  const step = new Uint8Array((n + 1) * (m + 1))
  let above = new Int32Array(m + 1)
  let row = new Int32Array(m + 1)
  for (let j = 1; j <= m; j++) {
    above[j] = j
    step[j] = 2
  }
  for (let i = 1; i <= n; i++) {
    row[0] = i
    const c = text.charCodeAt(i - 1)
    const at = i * (m + 1)
    step[at] = 1
    for (let j = 1; j <= m; j++) {
      const across = (above[j - 1] as number) + (c === sound.charCodeAt(j - 1) ? 0 : 1)
      const up = (above[j] as number) + 1
      const left = (row[j - 1] as number) + 1
      const best = Math.min(across, up, left)
      row[j] = best
      step[at + j] = best === across ? 0 : best === up ? 1 : 2
    }
    ;[above, row] = [row, above]
  }
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const s = step[i * (m + 1) + j]
    if (s === 0) put(--i, --j)
    else if (s === 1) i--
    else j--
  }
}
/** 锚点中间的一段一段比。很长又找不到锚点的，是两段不同的东西，不比 */
function between(text: string, sound: string, size: number, put: (i: number, j: number) => void): void {
  let head = 0
  let tail = 0
  const most = Math.min(text.length, sound.length)
  while (head < most && text[head] === sound[head]) {
    put(head, head)
    head++
  }
  while (tail < most - head && text.at(-1 - tail) === sound.at(-1 - tail)) {
    tail++
    put(text.length - tail, sound.length - tail)
  }
  const a = text.slice(head, text.length - tail)
  const b = sound.slice(head, sound.length - tail)
  if (!a || !b) return
  const inside = (i: number, j: number) => put(head + i, head + j)
  if (a.length * b.length <= CELLS) compare(a, b, inside)
  else if (size >= 4) chained(a, b, anchors(a, b, size), Math.floor(size * 0.7), inside)
}
function chained(text: string, sound: string, chain: readonly Pair[], size: number, put: (i: number, j: number) => void): void {
  let [i, j] = [0, 0]
  for (const [x, y] of [...chain, [text.length, sound.length] as Pair]) {
    if (x > i && y > j) between(text.slice(i, x), sound.slice(j, y), size, (a, b) => put(i + a, j + b))
    if (x < text.length) put(x, y)
    ;[i, j] = [x + 1, y + 1]
  }
}

/** 离得很远的几个锚点是碰巧：目录或版权页里也有一样的字。从两头去掉 */
function trimmed(chain: Pair[]): Pair[] {
  const FEW = 40
  const odd = (a: Pair, b: Pair) => b[0] - a[0] > 500 + 3 * (b[1] - a[1])
  let [from, to] = [0, chain.length]
  for (let k = 1; k < Math.min(chain.length, from + FEW); k++) if (odd(chain[k - 1] as Pair, chain[k] as Pair)) from = k
  for (let k = chain.length - 1; k > Math.max(from, to - FEW); k--) if (odd(chain[k - 1] as Pair, chain[k] as Pair)) to = k
  return chain.slice(from, to)
}

/** 差几个音。只要数字，不要排法 */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min((row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1), (row[j] as number) + 1, (next[j - 1] as number) + 1))
    row = next
  }
  return row[b.length] as number
}
const likeness = (a: string, b: string) => 1 - distance(a, b) / Math.max(1, a.length, b.length)

/** 在前后几个词的范围里，给一句找最像的一段。漏掉原文的音，比多出别的音更不像 */
function fit(text: string, sound: string, expected: number): Pair {
  const [n, m] = [text.length, sound.length]
  const rows = [new Int32Array(m + 1)]
  for (let i = 1; i <= n; i++) {
    const above = rows[i - 1] as Int32Array
    const row = new Int32Array(m + 1)
    row[0] = i * 2
    for (let j = 1; j <= m; j++) row[j] = Math.min((above[j - 1] as number) + (text[i - 1] === sound[j - 1] ? 0 : 1), (above[j] as number) + 2, (row[j - 1] as number) + 1)
    rows.push(row)
  }
  const last = rows[n] as Int32Array
  const best = Math.min(...last)
  let end = -1
  for (let j = 0; j <= m; j++) if (last[j] === best && (end < 0 || Math.abs(j - expected) < Math.abs(end - expected))) end = j
  let j = end
  for (let i = n; i > 0; ) {
    const here = (rows[i] as Int32Array)[j]
    if (j && here === ((rows[i - 1] as Int32Array)[j - 1] as number) + (text[i - 1] === sound[j - 1] ? 0 : 1)) {
      i--
      j--
    } else if (here === ((rows[i - 1] as Int32Array)[j] as number) + 2) i--
    else j--
  }
  return [j, end]
}

/** 每句的音连起来，和一段识别结果比 */
export function locate(sentences: readonly string[], voice: Voice, { anchor, enough }: Rules, ends: { first: boolean; last: boolean } = { first: true, last: true }): Located {
  const text = sentences.join('')
  const { sounds, words } = voice
  const begins: number[] = [0]
  for (const s of sentences) begins.push((begins.at(-1) as number) + s.length)
  const none: Located = { placed: sentences.map((): Placed => ({ state: 'none' })), covers: [0, 0] }
  const chain = trimmed(anchors(text, sounds, anchor))
  const [first, last] = [chain[0], chain.at(-1)]
  if (!first || !last) return none

  const pair = new Int32Array(text.length).fill(-1)
  // 两头没有锚点的地方：录音剩多长，原文就取差不多长
  const near = (length: number) => Math.ceil(length * 1.5) + 50
  const from = first[0] * first[1] <= CELLS ? 0 : Math.max(0, first[0] - near(first[1]))
  const rest = sounds.length - last[1]
  const to = (text.length - last[0]) * rest <= CELLS ? text.length : Math.min(text.length, last[0] + near(rest))
  chained(
    text.slice(from, to),
    sounds,
    chain.map(([i, j]) => [i - from, j]),
    Math.floor(anchor * 0.7),
    (i, j) => {
      pair[from + i] = j
    },
  )

  /** 第几个词的第一个音 */
  const starts: number[] = []
  voice.word.forEach((w, k) => {
    if (starts.length <= w) while (starts.length <= w) starts.push(k)
  })
  while (starts.length <= words.length) starts.push(sounds.length)
  const spans = sentences.map((_, n): Pair | null => {
    let [a, b] = [-1, -1]
    for (let i = begins[n] as number; i < (begins[n + 1] as number); i++) {
      const j = pair[i] as number
      if (j < 0) continue
      if (a < 0) a = j
      b = j + 1
    }
    return a < 0 ? null : [a, b]
  })
  const nextTo = (n: number, by: 1 | -1): Pair | null => {
    for (let k = n + by; k >= 0 && k < spans.length && Math.abs(k - n) < 40; k += by) if (spans[k]) return spans[k] as Pair
    return null
  }
  // 从头到尾、从尾到头各修一遍，让每句的两头落在最像的地方
  for (const back of [false, true])
    for (let k = 0; k < sentences.length; k++) {
      const n = back ? sentences.length - 1 - k : k
      const [span, own] = [spans[n], sentences[n] as string]
      if (!span || sounds.slice(...span) === own) continue
      const lo = voice.word[span[0]] as number
      const hi = (voice.word[span[1] - 1] as number) + 1
      const a = Math.max(starts[Math.max(0, lo - 8)] as number, nextTo(n, -1)?.[1] ?? 0)
      const b = Math.min(starts[Math.min(words.length, hi + 8)] as number, nextTo(n, 1)?.[0] ?? sounds.length)
      const [x, y] = a < b ? fit(own, sounds.slice(a, b), span[1] - a) : [0, 0]
      spans[n] = x < y ? [a + x, a + y] : null
    }
  return { placed: judge(sentences, spans, voice, starts, enough), covers: coverOf(begins, [ends.first ? 0 : first[0], ends.last ? text.length : last[0] + anchor]) }
}
/** 从第几句到第几句整句都在里面 */
function coverOf(begins: readonly number[], [from, to]: Pair): [number, number] {
  const a = begins.findIndex((b) => b >= from)
  let b = begins.length - 1
  while (b > 0 && (begins[b] as number) > to) b--
  return a < 0 || a >= b ? [0, 0] : [a, b]
}

/** 哪些本机就能定下 */
function judge(sentences: readonly string[], spans: readonly (Pair | null)[], { sounds, word, words }: Voice, starts: readonly number[], enough: number): Placed[] {
  /** 有音的句子。只有标点的不算 */
  const list = sentences.flatMap((own, n) => {
    const span = spans[n] ?? null
    return own ? [{ n, own, span, like: span ? likeness(own, sounds.slice(...span)) : 0, sure: false }] : []
  })
  type Item = (typeof list)[number]
  const near = (k: number, by: 1 | -1): Item | undefined => [1, 2, 3].map((d) => list[k + d * by]).find((x) => x?.span)
  list.forEach((x, k) => {
    if (!x.span) return
    const before = near(k, -1)?.span
    const after = near(k, 1)?.span
    const tight = Number(!!before && x.span[0] - before[1] <= 1) + Number(!!after && after[0] - x.span[1] <= 1)
    x.sure = x.like >= 0.75 && (x.own.length >= enough || tight === 2 || (tight === 1 && x.own.length >= enough / 2))
  })
  // 一串没把握的短句，前后两头都有把握，中间的声音长短也对得上，就整串一起认
  for (let k = 0; k < list.length; k++) {
    if (list[k]?.sure) continue
    let to = k
    while (to < list.length && !list[to]?.sure) to++
    const group = list.slice(k, to)
    const [before, after] = [list[k - 1]?.span, list[to]?.span]
    if (before && after && group.length <= 6 && group.every((x) => x.span)) {
      const heard = sounds.slice(before[1], after[0])
      const own = group.map((x) => x.own).join('')
      const like = heard ? likeness(own, heard) : 0
      const ratio = heard.length / own.length
      if (ratio >= 0.5 && ratio <= 1.8 && (like >= 0.5 || (group.length === 1 && own.length <= enough && like >= 0.3))) for (const x of group) x.sure = true
    }
    k = to
  }
  const out = sentences.map((): Placed => ({ state: 'none' }))
  for (const { n, span, like, sure } of list) {
    if (!span) continue
    const [a, b] = [word[span[0]] as number, word[span[1] - 1] as number]
    /** 一个词里有好几个音时，按第几个音算时间 */
    const time = (w: number, k: number) => {
      const { from, to } = words[w] as HeardWord
      const [first = 0, next = 1] = [starts[w], starts[w + 1]]
      return from + ((to - from) * (k - first)) / Math.max(1, next - first)
    }
    out[n] = { state: sure ? 'sure' : 'ask', from: time(a, span[0]), to: time(b, span[1]), words: [a, b + 1], like }
  }
  return out
}
