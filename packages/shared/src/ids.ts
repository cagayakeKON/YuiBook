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
