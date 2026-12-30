import { language, wrongTarget } from '@yuibook/languages'
import { type Explained, type GrammarPoint, type PosCode, posCodes, syntaxOf, type WordFix } from '@yuibook/shared'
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
    const fixes = finished(it.fixes).flatMap((f) => fixIn(line, f.n, f, lang))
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
        },
        whole: done(it),
        translated: done(it) || 'words' in it,
      },
    ]
  })
}

/** 还没有解释的词是第几个。词组里的词，词组有解释就行 */
export function missingWords({ text, words }: Pick<Line, 'text' | 'words'>, { words: found, phrases }: Pick<Explained, 'words' | 'phrases'>): number[] {
  const have = new Set(found.map((w) => w.at.join()))
  return words.flatMap((w, i) => (mustExplain(text, w) && !have.has(w.at.join()) && !phrases.some((p) => p.at[0] <= w.at[0] && w.at[1] <= p.at[1]) ? [i] : []))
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
