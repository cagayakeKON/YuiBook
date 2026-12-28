const KANA = /[\u3040-\u30ff]/
/** 例句后面常常直接接着译文，中间没有标记。看得准才分成两行，看不准就照原样写成一段 */
export function exampleOf(example: string, lang: string, native: string): { source: string; translation: string } {
  const text = example.trim()
  const end = lang === 'ja' ? text.search(/[。！？](?![。！？」』）])/) : text.search(/[.!?](?=\s)/)
  const source = text.slice(0, end + 1)
  const translation = end < 0 ? '' : text.slice(end + 1).trim()
  // 后面还是同一种文字时，可能只是例句的第二句
  const mixed = lang === 'ja' ? native !== 'ja' && KANA.test(translation) : native !== lang && /^[\x20-\x7e’‘“”–—…]*$/.test(translation)
  return translation && !mixed ? { source, translation } : { source: text, translation: '' }
}
