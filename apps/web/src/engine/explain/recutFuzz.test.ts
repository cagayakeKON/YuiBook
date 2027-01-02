import { language } from '@yuibook/languages'
import { type PosCode, type Recut, tokenHashOf, type Word } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { type Filled, fill, heldIn, howExplained, pieces, recutIn } from '../../data/index.ts'
import { movedIn } from '../../features/reader/recut.ts'
import { explainPrompt, type Line } from './prompt.ts'
import { missingWords, readExplained } from './read.ts'

/** 每次一样的随机数，出错时看第几回就能重来 */
function dice(seed: number) {
  let n = seed
  const next = () => {
    n = (n + 0x6d2b79f5) | 0
    let t = Math.imul(n ^ (n >>> 15), 1 | n)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const under = (max: number) => Math.floor(next() * max)
  return { under, maybe: (chance: number) => next() < chance, one: <T>(list: readonly T[]): T => list[under(list.length)] as T }
}
type Dice = ReturnType<typeof dice>
const LETTERS = [...'くちきかないもうあいつとてではがをにおいってちゃよ雪口利気']
const POS: PosCode[] = ['NOUN', 'VERB', 'ADJ', 'PART', 'AUX', 'ADV', 'PRON']

/** 把 [from, to) 随便切开 */
function cutUp(d: Dice, from: number, to: number): [number, number][] {
  const out: [number, number][] = []
  for (let at = from; at < to; ) {
    const end = Math.min(to, at + 1 + d.under(4))
    out.push([at, end])
    at = end
  }
  return out
}
function sentenceOf(d: Dice): Line {
  const runs = Array.from({ length: 1 + d.under(3) }, () => Array.from({ length: 1 + d.under(9) }, () => d.one(LETTERS)).join(''))
  let text = ''
  const words: Word[] = []
  for (const run of runs) {
    for (const at of cutUp(d, text.length, text.length + run.length)) {
      const t = (text + run).slice(...at)
      const own = d.maybe(0.08)
      words.push({ at, lemma: d.maybe(0.8) ? t : `${t}る`, pos: d.one(POS), meaning: own ? '我写的' : '', note: '', ...(d.maybe(0.5) && { reading: 'よみ' }), ...(d.maybe(0.05) && { overrides: { lemma: true as const } }) })
    }
    text += run + d.one(['。', '、', '……'])
    if (d.maybe(0.4)) words.push({ at: [text.length - 1, text.length], lemma: text.slice(-1), pos: 'PUNCT', meaning: '', note: '' })
  }
  const from = d.under(text.length)
  return { id: 'c001-0001', text, words, tokenHash: tokenHashOf(words), ...(d.maybe(0.4) && { ruby: [[from, Math.min(text.length, from + 1 + d.under(3))]] }) }
}
/** 模型可能写的：大多照规矩，也有编号写错、字不对、盖住标点的 */
function answer(d: Dice, line: Line) {
  const recuts = Array.from({ length: d.under(3) }, () => {
    const from = 1 + d.under(line.words.length)
    const to = Math.min(line.words.length + (d.maybe(0.05) ? 1 : 0), from + d.under(5))
    const [start, end] = [line.words[from - 1]?.at[0] ?? 0, line.words[to - 1]?.at[1] ?? line.text.length]
    return {
      from,
      to,
      words: cutUp(d, start, end).map((at) => {
        const t = line.text.slice(...at)
        const p = d.one(POS)
        return { t: d.maybe(0.03) ? `${t}x` : t, r: '', l: d.maybe(0.6) ? t : `${t}う`, k: d.maybe(0.3) ? 'よみ' : '', p, m: d.maybe(0.9) ? `意${at[0]}` : '', spoken: false }
      }),
    }
  })
  const words = line.words.flatMap((_, i) => (d.maybe(0.6) ? [{ n: i + 1, m: `义${i}` }] : []))
  return JSON.stringify({ sentences: [{ id: 1, translation: '译文', words, fixes: [], recuts, phrases: [], structure: '', grammar: [] }] })
}
const key = (w: { at: readonly number[] }) => w.at.join()

test('随机的句子、切法、用户改动和模型回答：怎么凑都不丢字、不重叠、不动用户写的，缺的词补得上', () => {
  const ja = language('ja')
  const count = Number(process.env.YUIBOOK_FUZZ ?? 3000)
  let used = 0
  for (let seed = 1; seed <= count; seed++) {
    const d = dice(seed)
    const line = sentenceOf(d)
    const source = { words: line.words.map(({ meaning: _, note: _n, overrides: _o, ...w }) => w) }
    const piece = { id: line.id, text: line.text, tokenHash: line.tokenHash, translation: '', structure: '', grammar: [], words: [...line.words] }
    const read = readExplained(answer(d, line), [line], 'ja')[0]
    if (!read) throw new Error(`第 ${seed} 回没有读出来`)
    const by = read.explained
    const now: Filled = fill(piece, by, source, true)
    const at = `第 ${seed} 回`
    // 没有打开“AI 自动修正分词”：切法和原来一样，缺的词照原来的补得齐
    const off = fill(piece, by, source)
    expect(off.words.map(key), at).toEqual(line.words.map(key))
    expect([recutIn(off), off.recuts], at).toEqual([false, by.recuts])
    const gone = missingWords(line, { ...by, recuts: [] })
    if (howExplained(off, 'done') === 'part') expect(gone.length, `${at} 关着时缺词却没有可补的`).toBeGreaterThan(0)
    const whole = { ...by, words: [...by.words, ...gone.map((i) => ({ at: (line.words[i] as Word).at, meaning: '补' }))] }
    expect(howExplained(fill(piece, whole, source), 'done'), `${at} 关着时补完还缺`).toBe('yes')
    // 接起来就是原文，不重叠，不越界
    expect(
      pieces(now)
        .map((p) => p.text)
        .join(''),
      at,
    ).toBe(line.text)
    for (const [i, w] of now.words.entries()) expect(w.at[0] >= (now.words[i - 1]?.at[1] ?? 0) && w.at[1] > w.at[0] && w.at[1] <= line.text.length, at).toBe(true)
    // 原来的切法和指纹不动
    expect(now.cut, at).toBe(piece.words)
    expect(now.tokenHash, at).toBe(line.tokenHash)
    const places = new Map(now.words.map((w) => [key(w), w]))
    const old = new Map(line.words.map((w) => [key(w), w]))
    for (const w of line.words) {
      // 有字的地方都还有词
      expect(
        now.words.some((x) => x.at[0] <= w.at[0] && w.at[0] < x.at[1]),
        at,
      ).toBe(true)
      // 用户写过的、改过的还是那个词
      if (w.meaning) expect(places.get(key(w))?.meaning, at).toBe('我写的')
      if (w.overrides) expect(places.get(key(w)), at).toMatchObject({ lemma: w.lemma, pos: w.pos })
    }
    // 新切的地方不在注音中间
    const edges = new Set(line.words.flatMap((w) => w.at))
    for (const [a, b] of line.ruby ?? []) for (const w of now.words) for (const n of w.at) expect(n > a && n < b && !edges.has(n), at).toBe(false)
    // 每一条重切都真的变了，互相不重叠
    const recuts: Recut[] = by.recuts ?? []
    for (const r of recuts)
      expect(
        r.words.every((w) => old.has(key(w))),
        at,
      ).toBe(false)
    if (recutIn(now)) used++
    // 点中的词跟着走
    const moved = movedIn([{ ...line, words: now.cut ?? [] }], [now])
    for (const [n, w] of line.words.entries()) {
      const to = now.words[moved(line.id, n) ?? -1]
      expect(to && to.at[0] <= w.at[0] && w.at[0] < to.at[1], at).toBe(true)
    }
    // 段末连着走的范围只看原来的切法
    const marks = (line.ruby ?? []).map(([a, b]) => ({ at: [a, b] as [number, number], type: 'ruby' as const, value: 'よみ' }))
    expect(heldIn({ ...now, words: now.cut ?? [], marks }, { show: true, lang: ja }), at).toEqual(heldIn({ ...line, words: [...line.words], marks }, { show: true, lang: ja }))
    // 说缺的补得上，补完就齐了；说齐了的不再问
    const missing = missingWords(line, by)
    const state = howExplained(now, 'done')
    if (state === 'part') expect(missing.length, `${at} 缺词却没有可补的`).toBeGreaterThan(0)
    const filled = { ...by, words: [...by.words, ...missing.map((i) => ({ at: (line.words[i] as Word).at, meaning: '补' }))] }
    expect(howExplained(fill(piece, filled, source, true), 'done'), `${at} 补完还缺`).toBe('yes')
    // 补词的请求里，要补的词都标了星号
    if (missing.length) expect(explainPrompt({ lang: 'ja', native: 'zh-Hans', title: '', author: '', before: [], after: [], names: [], lines: [line], only: [new Set(missing)] }).user.match(/\d+\*/g), at).toHaveLength(missing.length)
  }
  // 不是全都没有用上
  expect(used).toBeGreaterThan(count / 20)
})
