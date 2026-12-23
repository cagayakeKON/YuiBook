import { toHiragana } from '../kana.ts'
import type { Analyzed, Analyzer } from '../types.ts'
import type { Listener, Sounds } from './types.ts'

/** 每个假名的元音 */
const VOWEL = new Map(['あかさたなはまやらわがざだばぱゃゎ', 'いきしちにひみりぎじびぴ', 'うくすつぬふむゆるぐずぶぷゅ', 'えけせてねへめれげぜでべぺ', 'おこそとのほもよろごぞどぼぽょ'].flatMap((row) => [...row].map((c) => [c, row[0] as string] as const)))
/** 念起来一样的写成一样的 */
const SAME: Record<string, string> = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', ゎ: 'わ', を: 'お', ぢ: 'じ', づ: 'ず', ゔ: 'ぶ', ゐ: 'い', ゑ: 'え' }
const DIGIT = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう']
const TEN: [number, string, Record<number, string>][] = [
  [1000, 'せん', { 1: 'せん', 3: 'さんぜん', 8: 'はっせん' }],
  [100, 'ひゃく', { 1: 'ひゃく', 3: 'さんびゃく', 6: 'ろっぴゃく', 8: 'はっぴゃく' }],
  [10, 'じゅう', { 1: 'じゅう' }],
]
function under(n: number): string {
  let out = ''
  let rest = n
  for (const [unit, name, special] of TEN) {
    const d = Math.floor(rest / unit)
    rest %= unit
    if (d) out += special[d] ?? `${DIGIT[d]}${name}`
  }
  return out + DIGIT[rest]
}
/** 2016 → にせんじゅうろく。电话号码这类太长的，一个一个念 */
export function sayNumber(digits: string): string {
  const n = Number(digits)
  if (digits.length > 8 || (digits.length > 1 && digits.startsWith('0'))) return [...digits].map((d) => DIGIT[Number(d)] || 'ぜろ').join('')
  if (n === 0) return 'ぜろ'
  const man = Math.floor(n / 10000)
  return `${man ? `${under(man)}まん` : ''}${under(n % 10000)}`
}
const KANJI_DIGIT = '〇一二三四五六七八九'

/** 长音、小字、促音不分，连着的同一个元音只留一个：まぁ → ま、とうきょう → ときょ */
function squash(sounds: readonly (readonly [sound: string, from: number])[]): Sounds {
  let text = ''
  const from: number[] = []
  for (const [raw, at] of sounds) {
    let c = SAME[raw] ?? raw
    if (!VOWEL.has(c) && c !== 'ん') continue
    const before = VOWEL.get(text.at(-1) ?? '')
    if (c === 'う' && before === 'お') c = 'お'
    if (c === 'い' && before === 'え') c = 'え'
    if (c === before && 'あいうえお'.includes(c)) continue
    text += c
    from.push(at)
  }
  return { text, from }
}

const LATIN: Record<string, string> = Object.fromEntries('えー びー しー でぃー いー えふ じー えいち あい じぇい けー える えむ えぬ おー ぴー きゅー あーる えす てぃー ゆー ぶい だぶりゅー えっくす わい ぜっと'.split(' ').map((v, i) => [String.fromCharCode(97 + i), v]))
/** 没有读音的词：假名照写，数字念出来，字母一个一个念。不认识的汉字没有音 */
function spell(surface: string): [string, number][] {
  const out: [string, number][] = []
  const normal = toHiragana(surface.normalize('NFKC').length === surface.length ? surface.normalize('NFKC') : surface).toLowerCase()
  for (let i = 0; i < normal.length; ) {
    const digits = /^\d+/.exec(normal.slice(i))?.[0]
    const c = normal[i] ?? ''
    const kanji = KANJI_DIGIT.indexOf(c)
    const said = digits ? sayNumber(digits) : kanji >= 0 ? sayNumber(String(kanji)) : (LATIN[c] ?? c)
    for (const s of said) out.push([s, i])
    i += digits?.length ?? 1
  }
  return out
}
const wordsOf = (text: string, words: readonly { at: readonly [number, number]; reading?: string | undefined }[]): Sounds =>
  squash(
    words.flatMap(({ at: [from, to], reading }) => {
      if (!reading) return spell(text.slice(from, to)).map(([s, i]) => [s, from + i] as const)
      const kana = [...toHiragana(reading)]
      return kana.map((s, i) => [s, from + Math.floor((i * (to - from)) / kana.length)] as const)
    }),
  )

export const listenJapanese = (analyzer: Analyzer): Listener => ({
  anchor: 12,
  enough: 6,
  learn: (lines) => analyzer.learn(lines),
  read: ({ text, words }) => wordsOf(text, words),
  hear: (text) => wordsOf(text, analyzer.words({ text, ruby: [] }) as Analyzed[]),
})
