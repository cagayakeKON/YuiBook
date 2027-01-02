import { language, wrongTarget } from '@yuibook/languages'
import { type Explained, type GrammarPoint, isFunctionWord, type PosCode, posCodes, type Recut, syntaxOf, type Word, type WordFix } from '@yuibook/shared'
import { readPartly } from './json.ts'
import { type Line, mustExplain, type Name, WHY } from './prompt.ts'

/** 读出来的一句 */
export interface Read {
  /** 是第几句，从 0 起 */
  index: number
  explained: Explained
  /** 这一句全部写完了 */
  whole: boolean
  /** 译文写完了。断在后面时，译文还能留着 */
  translated: boolean
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const recordsIn = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : [])
// 结构按原文顺序对齐。错误编号交给 syntaxOf 拒绝，界面仍可显示完整原句。
function readSyntax(text: string, value: unknown) {
  if (!text.includes('\ufffc') || !Array.isArray(value)) return syntaxOf(text, value)
  let n = 0
  const parts = value.map((p) =>
    isRecord(p) && typeof p.text === 'string'
      ? {
          ...p,
          text: p.text.replace(/\[\[IMG_(\d+)\]\]/g, (token, id) => (id === String(++n) ? '\ufffc' : token)),
        }
      : p,
  )
  return syntaxOf(text, parts)
}

function translationOf(source: string, value: unknown) {
  const text = wordsIn(value)
  if (!source.includes('\ufffc')) return text
  const count = source.split('\ufffc').length - 1
  const seen = new Set<number>()
  // 纯文本出口显示图示，多图保留序号，允许翻译调整语序。
  return text
    .replace(/\[\[IMG_([^\]]*)\]\]|\ufffc/g, (_, id) => {
      const n = Number(id)
      if (!Number.isInteger(n) || n < 1 || n > count || seen.has(n)) return ''
      seen.add(n)
      return count === 1 ? '▧' : `▧[${n}]`
    })
    .replace(/\[\[IMG_[^\]]*\]?$/, '')
    .trim()
}

export const wordsIn = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export const grammarId = (lang: string, title: string): string => `${lang}:${title.replace(/\s+/g, ' ').trim()}`
export const grammarOf = (lang: string, title: string, meaning: string, more: Partial<GrammarPoint> = {}): GrammarPoint => ({ id: grammarId(lang, title), title, meaning, detail: '', example: '', ...more })

export const posIn = (v: unknown): PosCode => posCodes.find((p) => p === v) ?? 'X'
/** 说原形错了的一条。和现在一样的、对不上又没有说明原因的，不信 */
function fixIn(line: Line, n: unknown, { why, l, r, p }: Record<string, unknown>, lang: string): WordFix[] {
  const word = typeof n === 'number' ? line.words[n - 1] : undefined
  const surface = word && line.text.slice(...word.at)
  if (!word || !surface || !mustExplain(line.text, word)) return []
  if (why === WHY.none) return [{ at: word.at, lemma: '', pos: 'X' }]
  const right = language(lang).explain.correct({ text: surface, reading: word.reading }, { lemma: wordsIn(l), reading: wordsIn(r) }, why === WHY.spoken)
  if (!right?.lemma || posIn(p) === 'PUNCT') return []
  const known = word.lemmaReading ?? (surface === word.lemma ? word.reading : undefined)
  // 原形没有错、也没有说清是哪种读音的，不用改
  if (right.lemma === word.lemma && (!right.reading || right.reading === known)) return []
  return [{ at: word.at, ...right, pos: posIn(p) }]
}

const LETTERS = /^[\p{L}\p{M}\p{N}'’-]+$/u
type Cut = Recut['words'][number]
/** 说切错了的一段，核对以后能用的：真的变了的几小段；位置没有变的词，只用它的意思和原形 */
type Recutting = Pick<Explained, 'words'> & { recuts: Recut[]; fixes: WordFix[] }

/** 把说切错了的一段读成一个个词。接起来要和原文一字不差，实词要有意思。有一样不对就都不信 */
function cutsIn(line: Line, [from, to]: readonly [number, number], list: readonly Record<string, unknown>[], lang: string): Cut[] {
  const { correct } = language(lang).explain
  let at = from
  const words: Cut[] = []
  for (const w of list) {
    const t = typeof w.t === 'string' ? w.t : ''
    const [pos, meaning] = [posIn(w.p), wordsIn(w.m)]
    const small = isFunctionWord({ pos })
    if (!LETTERS.test(t) || !line.text.startsWith(t, at) || pos === 'PUNCT' || (!small && !meaning)) return []
    const reading = correct({ text: t }, { lemma: t, reading: wordsIn(w.r) }, false)?.reading
    const right = correct({ text: t, reading }, { lemma: wordsIn(w.l), reading: wordsIn(w.k) }, w.spoken === true)
    words.push({ at: [at, at + t.length], lemma: right?.lemma ?? t, ...(reading && { reading }), ...(right?.reading && { lemmaReading: right.reading }), pos: right || small ? pos : 'X', meaning })
    at += t.length
  }
  return at === to ? words : []
}
/** 位置没有变的词，说的原形是不是真的另一个词。只是写法不同（ない 写成 無い）的不算 */
function otherWord(line: Line, old: Word, { spoken, l, k, p }: Record<string, unknown>, lang: string): WordFix[] {
  const known = old.lemmaReading ?? (line.text.slice(...old.at) === old.lemma ? old.reading : undefined)
  return fixIn(line, line.words.indexOf(old) + 1, { why: spoken === true ? WHY.spoken : WHY.wrong, l, r: k, p }, lang).filter((f) => (f.lemma === old.lemma ? known : (f.reading ?? f.lemma) !== (known ?? old.lemma)))
}
/** 本来是一个动词或形容词，只是把词尾拆了下来：行かない 拆成 行か、ない */
function onlyEnding(line: Line, old: readonly Word[], words: readonly Cut[], lang: string): boolean {
  const verbal = (pos: PosCode) => pos === 'VERB' || pos === 'ADJ'
  const { attached } = language(lang).explain
  const textOf = (w: Cut) => line.text.slice(...w.at)
  return old.length === 1 && !!old[0] && verbal(old[0].pos) && !!words[0] && verbal(words[0].pos) && words.slice(1).every((w, i) => w.pos === 'AUX' || !!attached?.(textOf(w), textOf(words[i] as Cut)))
}
/**
 * 说切错了的一段。新旧都在同一处断开的，从那里分成几小段，一小段一小段地看，只留真的变了的。
 * 不切断书上印的注音，不碰用户改过的词，不把词尾从动词上拆下来：碰到的那一小段照原来的切法。
 */
function recutIn(line: Line, { from, to, words }: Record<string, unknown>, lang: string): Recutting {
  const out: Recutting = { recuts: [], words: [], fixes: [] }
  const olds = typeof from === 'number' && typeof to === 'number' && from > 0 ? line.words.slice(from - 1, to) : []
  const [first, last] = [olds[0], olds.at(-1)]
  if (!first || !last || olds.length !== Number(to) - Number(from) + 1) return out
  const said = recordsIn(words)
  const list = cutsIn(line, [first.at[0], last.at[1]], said, lang)
  const edges = new Set(olds.flatMap((w) => w.at))
  let start = 0
  for (const [n, { at }] of list.entries()) {
    if (olds.some((w) => w.at[0] < at[1] && w.at[1] > at[1])) continue
    const group = list.slice(start, n + 1)
    const span: [number, number] = [list[start]?.at[0] ?? 0, at[1]]
    start = n + 1
    const before = olds.filter((w) => w.at[0] >= span[0] && w.at[1] <= span[1])
    const [old] = before
    if (!old || old.at[0] !== span[0] || before.at(-1)?.at[1] !== span[1]) continue
    if (before.length === 1 && group.length === 1) {
      if (!mustExplain(line.text, old)) continue
      if (group[0]?.meaning) out.words.push({ at: old.at, meaning: group[0].meaning })
      out.fixes.push(...otherWord(line, old, said[n] ?? {}, lang))
      continue
    }
    const through = (i: number) => !edges.has(i) && !!line.ruby?.some(([a, b]) => i > a && i < b)
    if (before.some((w) => w.overrides) || group.some((w) => w.at.some(through)) || onlyEnding(line, before, group, lang)) continue
    out.recuts.push({ at: span, words: group })
  }
  return out
}

/** 一边收一边读：收到哪里给到哪里。编号换成在句子里的位置，对不上的不要 */
export function readExplained(text: string, lines: readonly Line[], lang: string): Read[] {
  const { value, done } = readPartly(text)
  const seen = new Set<number>()
  return recordsIn(isRecord(value) ? value.sentences : null).flatMap((it) => {
    const index = typeof it.id === 'number' ? it.id - 1 : -1
    const line = lines[index]
    // 同一句写了两次的，以第一次的为准
    if (!line || seen.has(index)) return []
    seen.add(index)
    const wordAt = (n: unknown) => (typeof n === 'number' ? line.words[n - 1] : undefined)
    // 写到一半的词先不给，免得一个字一个字地跳
    const finished = (v: unknown) => recordsIn(v).filter(done)
    const got = new Set<number>()
    const words = finished(it.words).flatMap((w) => {
      const word = wordAt(w.n)
      const meaning = wordsIn(w.m)
      if (!word || !meaning || got.has(w.n as number)) return []
      got.add(w.n as number)
      return [{ at: word.at, meaning }]
    })
    const again = finished(it.recuts).map((r) => recutIn(line, r, lang))
    // 平时那两栏写过的，以那里为准
    for (const w of again.flatMap((r) => r.words)) if (!words.some((x) => x.at === w.at)) words.push(w)
    const fixes = [...finished(it.fixes).flatMap((f) => fixIn(line, f.n, f, lang)), ...again.flatMap((r) => r.fixes)]
    const recuts = again.flatMap((r) => r.recuts)
    const phrases = finished(it.phrases).flatMap((p) => {
      const [first, last] = [wordAt(p.from), wordAt(p.to)]
      const meaning = wordsIn(p.m)
      return first && last && meaning && first.at[0] < last.at[0] ? [{ at: [first.at[0], last.at[1]] as [number, number], meaning }] : []
    })
    const grammar = finished(it.grammar).flatMap((g) => {
      const title = wordsIn(g.title)
      return title ? [grammarOf(lang, title, wordsIn(g.m))] : []
    })
    return [
      {
        index,
        explained: {
          translation: translationOf(line.text, it.translation),
          words,
          phrases,
          structure: wordsIn(it.structure),
          ...(it.syntax ? { syntax: readSyntax(line.text, it.syntax) } : {}),
          grammar: grammar.filter((g, i) => grammar.findIndex((x) => x.id === g.id) === i),
          ...(fixes.length && { fixes: fixes.filter((f, i) => fixes.findIndex((x) => x.at === f.at) === i) }),
          // 同一段说了两次的，以第一次的为准
          ...(recuts.length && { recuts: recuts.filter((r, i) => !recuts.slice(0, i).some((x) => x.at[0] < r.at[1] && x.at[1] > r.at[0])) }),
        },
        whole: done(it),
        translated: done(it) || 'words' in it,
      },
    ]
  })
}

/** 用户自己写过东西的词。AI 重新切词时换不掉它 */
const written = (w: Word) => !!(w.overrides || w.meaning || w.note)
/** 还没有解释的词是第几个。词组里的词，词组有解释就行；切错了的词不再显示，不用补。用户写过的词挡住了重切的，还显示原来的，要补 */
export function missingWords({ text, words }: Pick<Line, 'text' | 'words'>, { words: found, phrases, recuts = [] }: Pick<Explained, 'words' | 'phrases' | 'recuts'>): number[] {
  const have = new Set(found.map((w) => w.at.join()))
  const used = recuts.filter((r) => !words.some((w) => written(w) && w.at[0] < r.at[1] && w.at[1] > r.at[0] && !r.words.some((x) => x.at.join() === w.at.join())))
  return words.flatMap((w, i) => (mustExplain(text, w) && !have.has(w.at.join()) && ![...phrases, ...used].some((p) => p.at[0] <= w.at[0] && w.at[1] <= p.at[1]) ? [i] : []))
}
/** 译文不能用：空的，或者混着没有翻译的原文 */
export const isBad = (translation: string, lang: string, native: string): boolean => !translation.trim() || wrongTarget(translation, native) || (native !== lang && language(lang).explain.leaks(translation))

export function readNames(text: string, names: readonly { text: string }[]): Name[] {
  const { value } = readPartly(text)
  return recordsIn(isRecord(value) ? value.names : null).flatMap((it) => {
    const name = typeof it.n === 'number' ? names[it.n - 1] : undefined
    const translation = wordsIn(it.translation)
    return name && translation ? [{ text: name.text, translation }] : []
  })
}
