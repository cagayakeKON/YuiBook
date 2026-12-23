import nlp from 'compromise'
import { splitWords } from '../segment.ts'
import type { Analyzed, Analyzer, Range } from './types.ts'

/** 按这个顺序看，先对上的算 */
const TAGS: [tag: string, result: Pick<Analyzed, 'pos' | 'type' | 'form'>][] = [
  ['Modal', { pos: 'AUX', type: 'modal' }],
  ['Pronoun', { pos: 'PRON' }],
  ['Person', { pos: 'PROPN', type: 'person' }],
  ['Place', { pos: 'PROPN', type: 'place' }],
  ['ProperNoun', { pos: 'PROPN' }],
  ['Copula', { pos: 'AUX' }],
  ['Auxiliary', { pos: 'AUX' }],
  ['Gerund', { pos: 'VERB', form: ['gerund'] }],
  ['PastTense', { pos: 'VERB', form: ['past'] }],
  ['Verb', { pos: 'VERB' }],
  ['Adjective', { pos: 'ADJ' }],
  ['Negative', { pos: 'PART' }],
  ['Adverb', { pos: 'ADV' }],
  ['Determiner', { pos: 'DET' }],
  ['Conjunction', { pos: 'CCONJ' }],
  ['Preposition', { pos: 'ADP' }],
  ['Value', { pos: 'NUM' }],
  ['Plural', { pos: 'NOUN', form: ['plural'] }],
  ['Noun', { pos: 'NOUN' }],
  ['Expression', { pos: 'INTJ' }],
]
/** 很常见、但程序总是认错的 */
const FIXED = new Map<string, Pick<Analyzed, 'pos' | 'type' | 'lemma'>>([
  ...['my', 'your', 'his', 'her', 'its', 'our', 'their'].map((w) => [w, { pos: 'DET', lemma: w }] as const),
  ...['nothing', 'something', 'anything', 'everything', 'nobody', 'somebody', 'anybody', 'everybody', 'none'].map((w) => [w, { pos: 'PRON', lemma: w }] as const),
  ...['who', 'whom', 'whose', 'which'].map((w) => [w, { pos: 'PRON', type: 'relative', lemma: w }] as const),
  ...['when', 'whether', 'because', 'although', 'though', 'while', 'if', 'unless', 'until', 'since'].map((w) => [w, { pos: 'SCONJ', lemma: w }] as const),
  ...['many', 'much', 'few', 'several'].map((w) => [w, { pos: 'DET', lemma: w }] as const),
])
const MODALS: Record<string, string> = { could: 'can', would: 'will', might: 'may', should: 'should' }
/** 单数本来就以 ie 结尾 */
const IE = /^(?:prairie|movie|cookie|zombie|tie|pie|lie|die|calorie|genie|pixie|brownie|birdie|collie|eerie|rookie|necktie|magpie)s$/

/** 连字符接起来的算一个词：daisy-chain */
function spans(text: string): Range[] {
  const out: Range[] = []
  for (const at of splitWords(text, 'en')) {
    const last = out.at(-1)
    if (last && /^[-‐‑]$/.test(text.slice(last[1], at[0]))) last[1] = at[1]
    else out.push([...at])
  }
  return out
}

interface Term {
  text: string
  normal: string
  tags: string[]
  root?: string
}
export function english(): Analyzer {
  return {
    learn() {},
    words({ text }) {
      const doc = nlp(text)
      doc.compute('root')
      const terms = (doc.json() as { terms: Term[] }[]).flatMap((s) => s.terms).filter((t) => t.text)
      let from = 0
      const placed = terms.map((t) => {
        const at = text.indexOf(t.text, from)
        if (at >= 0) from = at + t.text.length
        return { ...t, at }
      })
      return spans(text).map((at): Analyzed => {
        const surface = text.slice(...at)
        const lower = surface.toLowerCase().replaceAll('’', "'")
        const inside = placed.filter((t) => t.at >= 0 && t.at < at[1] && t.at + t.text.length > at[0])
        const term = inside[0]
        const fixed = FIXED.get(lower)
        if (fixed) return { at, ...fixed }
        const tag = TAGS.find(([name]) => term?.tags.includes(name))?.[1] ?? { pos: 'X' as const }
        // 句首的普通词也会大写，认成专有名词的才保留大写
        if (tag.pos === 'PROPN') return { at, lemma: surface.replace(/['’]s$/, ''), ...tag }
        if (tag.type === 'modal') return { at, lemma: MODALS[lower] ?? lower, ...tag }
        const whole = inside.length === 1 && !lower.includes("'") && !lower.includes('-')
        const root = IE.test(lower) ? lower.slice(0, -1) : whole && tag.pos !== 'ADV' ? term?.root || lower : lower.replace(/'s$/, '')
        return { at, lemma: root.toLowerCase(), ...tag }
      })
    },
  }
}
