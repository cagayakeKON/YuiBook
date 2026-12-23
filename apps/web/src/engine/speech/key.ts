import { language } from '@yuibook/languages'
import { hash, type Word } from '@yuibook/shared'
import { SENTENCES, WORDS } from '../../data/sounds/index.ts'

/** 要念的一个声音 */
export interface Wanted {
  /** 缓存的钥匙。不看模型，换了模型也不重念 */
  key: string
  /** 存成文件时叫什么，后面还要加上时间 */
  file: string
  lang: string
  voice: string
  /** 送去念的文字 */
  text: string
  /** 换一种送法：汉字换成假名。重新念单词时用 */
  other: string | null
  /** 存着的念的是别的文字时，要不要重新念。单词的钥匙里已经有文字了，不用再看 */
  strict: boolean
  bookId: string | null
}

/** 尖括号会被当成动作，不会念 */
const clean = (text: string) => text.replace(/[<>\s]+/g, ' ').trim()
/** 没有字的句子，例如“……”，不送去念 */
export const isSilent = (text: string): boolean => !/[\p{L}\p{N}]/u.test(text)

/** 书上的注音和词典不同的词，换成读音再送。画面上还是原文 */
export function spoken(lang: string, { text, words }: { text: string; words: readonly Pick<Word, 'at' | 'reading' | 'dictionaryReading'>[] }): string {
  let out = ''
  let at = 0
  if (language(lang).speech.sayable)
    for (const w of words) {
      if (!w.dictionaryReading || !w.reading || w.at[0] < at) continue
      out += text.slice(at, w.at[0]) + w.reading
      at = w.at[1]
    }
  return clean(out + text.slice(at))
}

/** 一本书的，或者这本书的一种声音的 */
export const sentencePrefix = (bookId: string, voice?: string): string => `${SENTENCES}${bookId}/${voice === undefined ? '' : `${voice}/`}`
export const speechFolder = (bookId: string, voice: string): string => `books/${bookId}/speech/${voice}`

/** 书里的一句。钥匙是书、声音和句子的编号，书和书不共用 */
export function sentenceWanted(book: { id: string; lang: { code: string } }, s: { id: string; text: string; words: readonly Pick<Word, 'at' | 'reading' | 'dictionaryReading'>[] }, voice: string): Wanted {
  return {
    key: sentencePrefix(book.id, voice) + s.id,
    file: `${speechFolder(book.id, voice)}/${s.id}`,
    lang: book.lang.code,
    voice,
    text: spoken(book.lang.code, s),
    other: null,
    strict: true,
    bookId: book.id,
  }
}

export interface ShortText {
  text: string
  lang: string
  /** 读音。写法一样、读音不同的分开存 */
  reading?: string | undefined
  /** 书上的读音和词典不同，汉字多半会念错，直接送读音 */
  unusual?: boolean | undefined
}
/** 单词，和别的没有句子编号的短文字。所有的书共用 */
export function wordWanted({ text, lang, reading = '', unusual = false }: ShortText, voice: string): Wanted {
  const { plain, sayable } = language(lang).speech
  const [form, sound] = [plain(text), plain(reading)]
  const kana = sayable && sound && sound !== form ? clean(reading) : null
  const written = clean(text)
  const key = `${WORDS}${lang}/${voice}/${form}/${sound === form ? '' : sound}`
  return { key, file: `words/${hash(key).toString(36)}`, lang, voice, text: unusual && kana ? kana : written, other: kana && (unusual ? written : kana), strict: false, bookId: null }
}
