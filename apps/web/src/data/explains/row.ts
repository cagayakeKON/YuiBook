import { type Explained, hash, type LookupResult, sourceKey } from '@yuibook/shared'

import type { FavoriteDraft } from '../commands/favorites.ts'

/** 一句的解释。一句一行，边做边存时互不影响 */
export interface ExplainRow extends Explained {
  /** 书、母语、句子的编号、原文 */
  key: string
  bookId: string
  native: string
  sentenceId: string
  /** 解释的是什么原文。改过原文就对不上了，改回来还在 */
  text: string
  /** 对方不肯回答这一句。记下来，不反复花钱去试 */
  refused?: true
  /** 哪个模型、第几版提示词写的，是不是半价。都只是记着，换了不重做 */
  model: string
  prompt: number
  flex: boolean
  cost: number
  madeAt: number
}
/** 一问一答 */
export interface Talk {
  question: string
  answer: string
}
/** 一个词条，或者一次查询，和接着问的 */
export interface AnswerRow {
  key: string
  /** 只接着问过、没有查过的是 null，例如书里的一句 */
  result: LookupResult | null
  talks: Talk[]
  model: string
  cost: number
  madeAt: number
}

/** 词条：这个词、词组、语法一般有哪些意思。写法、读音、词类都一样的才是同一条 */
export interface CardName {
  native: string
  lang: string
  kind: 'word' | 'phrase' | 'grammar'
  text: string
  /** 不知道是空的 */
  reading: string
  /** 名词、动词这几大类。不知道是空的 */
  sort: string
}
export const cardPrefix = ({ native, lang, kind, text }: Pick<CardName, 'native' | 'lang' | 'kind' | 'text'>): string => `c/${native}/${lang}/${kind}/${text}//`
export const cardKey = (c: CardName): string => `${cardPrefix(c)}${c.reading}/${c.sort}`
/** 有好几条时用哪一条：读音、词类对得上的。有一边不知道，也算对得上 */
export function cardIn(rows: readonly AnswerRow[], c: CardName): AnswerRow | undefined {
  const exact = rows.find((r) => r.key === cardKey(c))
  if (exact) return exact
  const at = cardPrefix(c).length
  return rows.find((r) => {
    const [reading = '', sort = ''] = r.key.slice(at).split('/')
    return (!reading || !c.reading || reading === c.reading) && (!sort || !c.sort || sort === c.sort)
  })
}
/** 太长的文字不整个写进钥匙里 */
const brief = (text: string): string => (text.length <= 80 ? text : `${text.length}~${hash(text).toString(36)}~${hash([...text].reverse().join('')).toString(36)}`)
/** 打字问的。从书里选的字，在哪一句也算在内 */
export const askKey = (native: string, text: string, place?: { bookId: string; sentenceId: string } | null): string => `q/${native}/${brief(text)}${place ? `//${place.bookId}/${place.sentenceId}` : ''}`
export const imageKey = (native: string, image: string): string => `i/${native}/${brief(image)}`
/** 追问随实际出处，阅读、收藏和回看同一出处共用。两个同名词的不同原句不共享回答。 */
export const talkKey = (native: string, r: Pick<LookupResult, 'lang' | 'kind' | 'query' | 'origin' | 'image'> & { draft?: FavoriteDraft }): string => {
  const context = r.origin ? JSON.stringify([r.origin.image ?? r.origin.text, r.origin.index, r.origin.slot]) : (r.image ?? (r.draft?.source.from === 'book' ? sourceKey(r.draft) : undefined))
  return 't/' + native + '/' + r.lang + '/' + r.kind + '/' + brief(r.query) + (context ? '//' + brief(context) : '')
}

/** 一本书的，或者一章的 */
export const explainPrefix = (bookId: string, native: string, chapter?: string): string => `${bookId}/${native}/${chapter === undefined ? '' : `${chapter}-`}`
export const explainKey = (bookId: string, native: string, s: { id: string; text: string }): string => `${explainPrefix(bookId, native)}${s.id}/${hash(s.text).toString(36)}`
/** 钥匙里的句子编号 */
export const sentenceIn = (key: string): string => key.split('/').at(-2) ?? ''
