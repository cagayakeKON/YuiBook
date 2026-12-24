import { NATIVE } from '@yuibook/languages'
import { type Terms, terms } from '@yuibook/locales'

export interface Tagged {
  pos: string
  type?: string | undefined
  form?: readonly string[] | undefined
}
export interface WordTerms {
  /** 用哪种语言写的，写在 lang 里 */
  lang: string
  /** 词性，例如“五段动词”。不知道是什么词就是空的 */
  word(word: Tagged): string
  /** 变形，例如“被动·过去” */
  form(word: Tagged): string
  /** 一个意思的用法，例如“自动词·他动词”。不认识的不写 */
  use(codes: readonly string[]): string
  accent(list: readonly number[]): string
}
/**
 * 词性、变形、重音的叫法。native 是解释语言：这本书的，或者收藏、查询时记下的，不是界面语言。
 * lang 是词的语言：同一个代码在不同语言里叫法不同，先找这种语言专用的。
 */
export function termsOf(lang: string, native: string = NATIVE): WordTerms {
  const code = native in terms ? (native as keyof typeof terms) : 'en'
  const all: Terms = terms[code]
  const find = (from: Record<string, string>, keys: string[]) => keys.map((k) => from[`${lang}_${k}`] ?? from[k]).find(Boolean)
  return {
    lang: code,
    word: ({ pos, type }) => (pos === 'X' && !type ? '' : (find(all.word, [...(type ? [`${pos}_${type}`] : []), pos]) ?? pos)),
    form: ({ form = [] }) => form.map((f) => find(all.form, [f]) ?? f).join(all.separator),
    use: (codes) => codes.flatMap((c) => find(all.use, [c]) ?? []).join(all.separator),
    accent: (list) => all.accent.replace('{{n}}', list.join('·')),
  }
}
