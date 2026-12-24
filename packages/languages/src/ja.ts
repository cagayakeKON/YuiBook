import { splitSentences, splitWords } from './segment.ts'
import type { Language } from './types.ts'

const KANA = /[\u3040-\u30ff]/
const KANJI = /[\u4e00-\u9fff々]/

/** 引号后面的“と云った”。とうとう、ところが这些是新的一句 */
const AFTER_QUOTE = /^(?:と(?!うとう|ころ|にかく|りあえず|っさ|ても|きどき|きに|きおり|もかく|もだち|たん|なり|ある|んで|んだ|おく)|って|などと|なんて|、)/

const letters = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '').length
/** 对话里四个字以内的碎片，和同一段引号里相邻的一句合起来：「比企谷。この舐めた作文は何だ？ */
function joinTiny(paragraph: string, sentences: string[]): string[] {
  const out: { text: string; from: number }[] = []
  let depth = 0
  let at = 0
  for (const s of sentences) {
    const from = paragraph.indexOf(s, at)
    at = from + s.length
    const last = out.at(-1)
    // 从原文里截取，中间的空格才不会丢
    if (last && depth > 0 && (letters(last.text) <= 4 || letters(s) <= 4) && at - last.from <= 60) last.text = paragraph.slice(last.from, at)
    else out.push({ text: s, from })
    depth = Math.max(0, depth + (s.match(/[「『]/g)?.length ?? 0) - (s.match(/[」』]/g)?.length ?? 0))
  }
  return out.map((o) => o.text)
}

export const ja: Language = {
  code: 'ja',
  space: '',
  font: 'mincho',
  verticalTitle: true,
  readingAbove: true,
  justify: true,
  lineWidth: { wide: 30, narrow: 26 },
  sample: 'あ',
  detect(text) {
    if (KANA.test(text)) return 1
    return KANJI.test(text) ? 0.6 : 0
  },
  // 日语小说里假名占四成以上；没有假名的是中文
  share: (text) => Math.min(1, (text.match(/[\u3041-\u30fa]/g)?.length ?? 0) / Math.max(1, text.match(/\p{L}/gu)?.length ?? 0) / 0.3),
  sentences: (text) => joinTiny(text, splitSentences(text, 'ja', { afterQuote: AFTER_QUOTE })),
  words: (text) => splitWords(text, 'ja'),
  ruby(text, reading) {
    if (!reading || reading === text || !KANJI.test(text)) return [{ text }]
    let head = 0
    let tail = 0
    while (head < text.length - 1 && text[head] === reading[head]) head++
    while (tail < text.length - head - 1 && text.at(-1 - tail) === reading.at(-1 - tail)) tail++
    const parts: { text: string; reading?: string }[] = [{ text: text.slice(head, text.length - tail), reading: reading.slice(head, reading.length - tail) }]
    if (head) parts.unshift({ text: text.slice(0, head) })
    if (tail) parts.push({ text: text.slice(-tail) })
    return parts
  },
  hearing: { code: 'ja', tidy: true },
  seconds: (text) => text.length * 0.17 + 0.7,
  speech: {
    // 只有汉字的词，不说是日语就会念成中文
    trial: '雨の音を聞きながら、ゆっくり本を読む。',
    style: 'Read this Japanese text aloud in a natural, calm voice.',
    // 半角变全角，片假名变平假名
    plain: (text) =>
      text
        .normalize('NFKC')
        .trim()
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)),
    sayable: true,
  },
  explain: {
    name: 'Japanese',
    notes: 'When the subject is left out, say in "structure" who it is, if the context tells. For a verb or adjective, explain the word itself, not its ending. Titles of grammar points use the usual form learners know, such as 〜ている, 〜てしまう, 〜わけではない.',
    reading: 'in hiragana',
    trial: 'そんなつもりで言ったわけではないのに、彼女は口をきいてくれなくなった。',
    // 引号里的可能是故意留着的原文。人名留着片假名不要紧，连着一整段才算
    leaks(translation) {
      const text = translation.replace(/[「『“"][^」』”"]*[」』”"]/g, '')
      const kana = text.match(/[ぁ-ゖァ-ヺ]/g)?.length ?? 0
      return kana >= 4 && kana / (text.match(/\p{L}/gu)?.length ?? 1) > 0.3
    },
  },
  width: (text) => text.length,
  tail(text) {
    if (text.length < 16) return text
    const comma = text.slice(0, -3).lastIndexOf('、')
    return comma > 0 && text.length - comma < 26 ? text.slice(comma + 1) : text.slice(-16)
  },
  startsFlush: (text) => /^[「『（]/.test(text),
  looksLikeSentence: (text) => text.length > 12,
}
