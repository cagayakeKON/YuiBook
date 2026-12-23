import { languages } from '@yuibook/languages'

const SURE = 0.7
const SAMPLE = 4000
/** 每种语言像不像，0 到 1。从中间取一段来看：开头常是书名和出版社，不能算数 */
export function likenessOf(text: string): Record<string, number> {
  const sample = text.slice(Math.max(0, (text.length - SAMPLE) / 2), (text.length + SAMPLE) / 2)
  return Object.fromEntries(languages.map((l) => [l.code, l.share(sample)]))
}
/** 看起来是哪种语言。看不出来是 null，让用户自己选 */
export function guess(likeness: Record<string, number>): string | null {
  const [best] = Object.entries(likeness).sort((a, b) => b[1] - a[1])
  return best && best[1] >= SURE ? best[0] : null
}
/** 选的语言和内容差得很远，要提醒一句 */
export const unlikely = (likeness: Record<string, number>, lang: string): boolean => (likeness[lang] ?? 0) < 0.15
