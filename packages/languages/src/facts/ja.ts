import type { WordFacts, WordInBook } from '../types.ts'
import type { WordTable } from './table.ts'

const HAN = /[\p{Script=Han}々]/u
const hiragana = (text: string) => text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
/** 每种词性在词表里是哪几种 */
const KINDS: Record<string, string> = { VERB: 'gisk', NOUN: 'nz', PRON: 'p', ADJ: 'aj', ADJ_na: 'j', ADJ_adnominal: 'r', ADV: 'd', CCONJ: 'c', INTJ: 't', PROPN_place: '' }
/** 起きる 是上一段，食べる 是下一段。看 る 前面的那个假名 */
const UPPER = /[いきしちにひみりぎじぢびぴ]る$/
const LOWER = /[えけせてねへめれげぜでべぺ]る$/
/** 没有词以小假名开头：ゅか、ゃない。っぽい、っす 是有的 */
const BROKEN = /^[ぁぃぅぇぉゃゅょゎァィゥェォャュョヮー]/
const CLASS: Record<string, string> = { g: 'godan', s: 'suru', k: 'kuru' }

interface Found {
  letter: string
  accent: number[]
}
/** 从一行里挑出这种词性的。kana 是假名写的词：词性对不上的多半是另一个词，不能借用 */
function pick(kinds: string, wanted: string, kana: boolean): Found | undefined {
  const all = kinds.split(' ').map((k): Found => ({ letter: k[0] ?? '', accent: k.length > 1 ? k.slice(1).split(',').map(Number) : [] }))
  const own = all.find((k) => wanted.includes(k.letter)) ?? all.find((k) => k.letter === 'x')
  if (own || kana) return own
  const [first] = all
  return first && all.every((k) => k.accent[0] === first.accent[0]) ? { letter: '', accent: first.accent } : undefined
}

export function japaneseFacts({ lemma, reading, pos, type, form }: WordInBook, table: WordTable | null): WordFacts {
  if (BROKEN.test(lemma) && pos !== 'INTJ') return { broken: true }
  const wanted = KINDS[type ? `${pos}_${type}` : pos] ?? KINDS[pos]
  if (wanted === undefined || type === 'person') return {}
  const kana = !HAN.test(lemma)
  /** 不知道读音时，这个写法只有一种读法才用 */
  const look = (written: string, said: string): (Found & { reading: string }) | undefined => {
    const rows = table?.find(written) ?? []
    const plain = said === hiragana(written) ? '' : said
    const row = said ? rows.find((r) => r.reading === plain) : rows.length === 1 ? rows[0] : undefined
    const found = row && pick(row.kinds, wanted, kana)
    return found && { ...found, reading: row.reading }
  }
  const given = reading ? hiragana(reading) : kana ? hiragana(lemma) : ''
  const found = look(lemma, given)
  const said = given || found?.reading || ''
  let accent = found?.accent ?? []
  // ゆっくりと、静かに：后面接的助词不改变重音
  if (!accent.length && pos === 'ADV' && /.[とに]$/.test(lemma)) accent = look(lemma.slice(0, -1), given.slice(0, -1))?.accent ?? []
  // 記憶する 和 記憶 一样
  if (!accent.length && pos === 'VERB' && /[\p{Script=Han}々]{2}する$/u.test(lemma)) accent = noun(table, lemma.slice(0, -2), given.slice(0, -2))
  const kind = pos === 'VERB' ? verbClass(lemma, said, found?.letter, table) : pos === 'NOUN' && !type && found?.letter === 'z' ? 'suru' : pos === 'ADJ' && !type && (found?.letter === 'j' || !/[いしき]$/.test(lemma)) ? 'na' : undefined
  return {
    ...(kind && !type ? { type: kind } : {}),
    ...(accent.length ? { accent } : {}),
    ...(!reading && !kana && said ? { reading: said } : {}),
    // 起きられる 可能是被动，也可能是“能起来”
    ...(kind && /^(?:kami|shimo|kuru)$/.test(kind) && form?.includes('passive') ? { form: form.map((f) => (f === 'passive' ? 'passive_potential' : f)) } : {}),
  }
}
const noun = (table: WordTable | null, written: string, said: string): number[] => {
  const row = table?.find(written).find((r) => r.reading === said)
  return (row && pick(row.kinds, 'nz', false)?.accent) ?? []
}

/** 哪一类动词。查不到又看不出来的不说 */
function verbClass(lemma: string, said: string, letter: string | undefined, table: WordTable | null): string | undefined {
  const known = letter && letter !== 'x' ? letter : undefined
  const ending = said || lemma
  const ichidan = UPPER.test(ending) ? 'kami' : LOWER.test(ending) ? 'shimo' : undefined
  if (known) return known === 'i' ? ichidan : CLASS[known]
  if (/来る$/.test(lemma) || /[てで]くる$/.test(lemma)) return 'kuru'
  if (/する$/.test(lemma)) return 'suru'
  if (!/[うくぐすつぬぶむる]$/.test(lemma)) return undefined
  if (!ichidan) return said || !/る$/.test(lemma) ? 'godan' : undefined
  // 食べ始める 没有收，看后一个动词 始める
  for (let i = 1; i < lemma.length - 1; i++) {
    if (!HAN.test(lemma[i] ?? '')) continue
    const letters = new Set(table?.find(lemma.slice(i)).map((r) => r.kinds.match(/[gi]/)?.[0]))
    if (letters.size === 1) return letters.has('i') ? ichidan : letters.has('g') ? 'godan' : undefined
  }
  return undefined
}
