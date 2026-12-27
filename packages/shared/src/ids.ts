import type { TextWord } from './content.ts'

/** 32 位哈希，只用来挑颜色和缩短编号，不用在安全上 */
export function hash(text: string): number {
  let n = 7
  for (const c of text) n = (n * 31 + (c.codePointAt(0) ?? 0)) >>> 0
  return n
}

export const chapterId = (n: number): string => `c${String(n).padStart(3, '0')}`
export const sentenceId = (chapter: string, n: number): string => `${chapter}-${String(n).padStart(4, '0')}`

/** 句子在哪一章：c003-0012、c003-0012.2 都是 c003 */
export const chapterOf = (sentence: string): string => sentence.slice(0, sentence.indexOf('-'))

/** 本机缓存用的同步摘要，两个 32 位累加器。也用于 Android 后台交接。 */
export function digestStrings(parts: readonly string[]): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (const s of parts) {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
    }
    h1 = Math.imul(h1 ^ 0xff, 0x01000193) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

/** 只在写入分词时算。固定词序和字段顺序，排除释义、AI 纠正、模型和分词器版本。 */
export function tokenHashOf(words: readonly TextWord[]): string {
  return digestStrings([JSON.stringify(words.map(({ at, lemma, pos, reading, lemmaReading }) => [at[0], at[1], lemma, pos, reading ?? '', lemmaReading ?? '']))])
}

export const tokenHashPattern = /^[0-9a-f]{16}$/
export const explainVersion = (s: { text: string; tokenHash: string }): string => `${hash(s.text).toString(36)}/${s.tokenHash}`
export const explainPrefix = (bookId: string, native: string, chapter?: string): string => `${bookId}/${native}/${chapter === undefined ? '' : `${chapter}-`}`
export const explainKey = (bookId: string, native: string, s: { id: string; text: string; tokenHash: string }): string => `${explainPrefix(bookId, native)}${s.id}/${explainVersion(s)}`

const short = (text: string): string => {
  const t = text.trim().replace(/\s+/g, ' ')
  return t.length <= 48 ? t : `${t.slice(0, 32)}~${hash(t).toString(36)}`
}
/** 同一个词在两台设备上各收藏一次，仍是一条；写法相同、读音不同的是两条 */
export const favoriteId = (kind: 'word' | 'sentence' | 'grammar', lang: string, text: string, reading = ''): string => [kind, lang, short(text), short(reading)].join(':').replace(/:$/, '')

export const bookmarkId = (bookId: string, sentence: string): string => `${bookId}/${sentence}`
export const editId = (bookId: string, sentence: string): string => `${bookId}/${sentence}`
export const timingEditId = (bookId: string, audioId: string, sentence: string): string => `${bookId}/${audioId}/${sentence}`
export const wordId = (lang: string, lemma: string, reading: string): string => [lang, short(lemma), short(reading)].join(':')

/** 由内容算出书的编号：同一个文件在两台设备上导入，编号一样 */
export async function fingerprint(content: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', typeof content === 'string' ? new TextEncoder().encode(content) : content)
  return Array.from(new Uint8Array(bytes).slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join('')
}
