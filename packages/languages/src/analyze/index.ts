import type { Listener } from './listen/types.ts'
import type { Analyzer, Dictionary } from './types.ts'

export { DICTIONARY_FILES, type Lindera, openDictionary } from './lindera.ts'
export type { Listener, Sounds } from './listen/types.ts'
export type * from './types.ts'

/** 按语言取分词的办法。词典很大，用到日语时才让外面去读 */
export async function analyzer(lang: string, dictionary: () => Promise<Dictionary>): Promise<Analyzer> {
  if (lang === 'ja') return (await import('./ja.ts')).japanese(await dictionary())
  if (lang === 'en') return (await import('./en.ts')).english()
  throw new Error(`language.unknown: ${lang}`)
}
/** 对齐录音时怎么比。没有写的语言不能对齐，Language 里的 hearing 也不要写 */
export async function listener(lang: string, dictionary: () => Promise<Dictionary>): Promise<Listener> {
  if (lang === 'ja') return (await import('./listen/ja.ts')).listenJapanese(await analyzer(lang, dictionary))
  if (lang === 'en') return (await import('./listen/en.ts')).listenEnglish()
  throw new Error(`language.unknown: ${lang}`)
}
