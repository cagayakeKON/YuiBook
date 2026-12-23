/** 浏览器自带的分句和分词。以后换成专门的词典时，只改各语言自己的文件 */
const segment = (text: string, lang: string, granularity: 'sentence' | 'word') => [...new Intl.Segmenter(lang, { granularity }).segment(text)]

export interface SentenceRules {
  /** 前一句停在这里时不断开，例如 Mr. */
  unfinished?: RegExp
  /** 前一句以引号结束，下一句又以它开头，就还是同一句：「……。」と云った。 */
  afterQuote?: RegExp
}
const OPENING = /[「『（(［[〈《【〔“‘]+\s*$/
const QUOTED = /[」』）)］\]〉》】〕”’"'][\s]*$/
const NO_WORDS = /^[^\p{L}\p{N}]*$/u

/** 自带的分句有几处不对，按各语言的规则修正。接起来和原文一字不差，只去掉句子之间的空白 */
export function splitSentences(text: string, lang: string, { unfinished, afterQuote }: SentenceRules = {}): string[] {
  const out: string[] = []
  let current = ''
  for (const { segment: part } of segment(text, lang, 'sentence')) {
    // 开引号被留在了前一句的末尾，挪到这一句来
    const opening = current.match(OPENING)?.[0] ?? ''
    const last = current.slice(0, current.length - opening.length)
    const next = opening + part
    const joined = !NO_WORDS.test(last) && (NO_WORDS.test(next) || unfinished?.test(last.trimEnd()) || (QUOTED.test(last) && afterQuote?.test(next)))
    if (joined || !last) current = last + next
    else {
      out.push(last)
      current = next
    }
  }
  return [...out, current].map((s) => s.trim()).filter(Boolean)
}
export const splitWords = (text: string, lang: string): [number, number][] =>
  segment(text, lang, 'word')
    .filter((s) => s.isWordLike)
    .map((s) => [s.index, s.index + s.segment.length])
