import { en } from './en.ts'
import { ja } from './ja.ts'
import type { Language } from './types.ts'

export { openTable, type WordTable } from './facts/table.ts'
export { dreamPreview, isNativeLang, matchNativeLanguage, NATIVE, type Native, type NativeCode, native, nativeLanguages, readingPreview } from './native.ts'
export { wrongTarget } from './target.ts'
export type { Language, WordFacts, WordInBook } from './types.ts'

/** 加一种语言：写一个文件，加进这里 */
export const languages = [ja, en] as const
export const defaultLanguage = languages[0]

export function language(code: string): Language {
  const found = languages.find((l) => l.code === code)
  if (!found) throw new Error(`language.unknown: ${code}`)
  return found
}
/** 认出一段文字是哪种语言。认不出时用第一种 */
export function detectLanguage(text: string): Language {
  const sample = text.slice(0, 4000)
  return languages.reduce((best, l) => (l.detect(sample) > best.detect(sample) ? l : best))
}
