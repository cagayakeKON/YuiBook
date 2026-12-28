import { app } from 'electron'
import en from '../../../../packages/locales/en/desktop.json' with { type: 'json' }
import zh from '../../../../packages/locales/zh-Hans/desktop.json' with { type: 'json' }

const all = { 'zh-Hans': zh, en }
type Words = typeof all.en
type Keys<T, P extends string = ''> = { [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Keys<T[K], `${P}${K}.`> }[keyof T & string]
export type TextKey = Keys<Words> | 'tray.working'

let language: keyof typeof all = 'en'
/** 界面还没有起来时，照系统的语言。中文都用简体 */
export function speak(wanted: string): void {
  const code = wanted || app.getLocale()
  language = /^zh/i.test(code) ? 'zh-Hans' : 'en'
}
export const spoken = (): string => language
export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  const words = all[language] as unknown as Record<string, Record<string, string>>
  const [group = '', name = ''] = key.split('.')
  const found = words[group]?.[name] ?? words[group]?.[`${name}_${values.count === 1 ? 'one' : 'other'}`] ?? key
  return found.replace(/\{\{(\w+)\}\}/g, (_, hole: string) => String(values[hole] ?? ''))
}
/** 小窗自己不带翻译，要用的那几句随状态一起给 */
export const sectionOf = (section: 'mini' | 'quick'): Record<string, string> => all[language][section]
