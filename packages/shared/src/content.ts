import { z } from 'zod'

/** 词性用通用代码（UPOS），小类和变形也是代码，显示时再翻译成界面语言。 */
export const posCodes = ['NOUN', 'PRON', 'PROPN', 'VERB', 'AUX', 'ADJ', 'ADV', 'CCONJ', 'SCONJ', 'INTJ', 'ADP', 'PART', 'DET', 'NUM', 'X', 'PUNCT'] as const
export const grammarTag = {
  pos: z.enum(posCodes).default('X'),
  type: z.string().optional(),
  form: z.array(z.string()).optional(),
}

/** 文字在原句里的位置：从第几个字符到第几个字符（不含） */
export const range = z.tuple([z.number().int().min(0), z.number().int().min(0)])

export const textWord = z.object({
  at: range,
  lemma: z.string(),
  reading: z.string().optional(),
  lemmaReading: z.string().optional(),
  /** 分词器给的读音，和采用的读音不一样时才有 */
  dictionaryReading: z.string().optional(),
  ...grammarTag,
})
/** 原书印在字上的东西，按位置记，永远不改：注音、强调、夹在字里的图、注释 */
export const textMark = z.object({ at: range, type: z.enum(['ruby', 'em', 'image', 'note']), value: z.string().optional() })
export const textSentence = z.object({
  id: z.string(),
  paragraph: z.number().int(),
  text: z.string(),
  words: z.array(textWord),
  marks: z.array(textMark).optional(),
})
/** 一章从上到下有什么。文字只写第几段，内容在 sentences 里 */
export const textBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), paragraph: z.number().int(), style: z.enum(['body', 'heading', 'quote', 'verse']) }),
  z.object({ type: z.literal('image'), file: z.string(), size: z.enum(['page', 'small']), width: z.number(), height: z.number(), alt: z.string() }),
  z.object({ type: z.literal('break') }),
])
export const chapterKind = z.enum(['body', 'front', 'back'])
export const textPack = z.object({
  version: z.number(),
  chapter: z.string(),
  title: z.string().default(''),
  kind: chapterKind.default('body'),
  sentences: z.array(textSentence),
  /** 没有的话，就是一段接一段的正文 */
  blocks: z.array(textBlock).optional(),
})
/** 不用读正文就知道的事。打开应用时只读它，正文读到哪一章才取哪一章 */
export const outlineChapter = z.object({
  id: z.string(),
  title: z.string(),
  kind: chapterKind,
  characters: z.number(),
  images: z.number(),
  /** 原书印了几处注音 */
  ruby: z.number().default(0),
  /** 每句念一遍大约几秒，有几个就是有几句 */
  seconds: z.array(z.number()),
  /** 分词做完了，正文已经存好 */
  done: z.boolean(),
})
export const outline = z.object({
  version: z.number(),
  /** 用第几版规则读出来的 */
  parser: z.number(),
  chapters: z.array(outlineChapter),
  /** 插图也都存好了。到这一步导入才算做完 */
  pictures: z.boolean().default(false),
})
/** 找东西用的：每句的文字，每个词在第几句出现过 */
export const findPack = z.object({ version: z.number(), chapter: z.string(), texts: z.array(z.string()), words: z.record(z.string(), z.array(z.number())) })

export const grammarPoint = z.object({
  id: z.string(),
  title: z.string(),
  meaning: z.string(),
  detail: z.string().default(''),
  example: z.string().default(''),
})
/** 一个词，或者连在一起的几个词（词组）在这一句里的意思 */
export const explainWord = z.object({ at: range, meaning: z.string(), note: z.string().optional() })
/** AI 说原形错了的词：对的原形、读音、词性。lemma 空着，是说书里这几个字不是一个词 */
export const wordFix = z.object({ at: range, lemma: z.string(), reading: z.string().optional(), pos: grammarTag.pos })
export const explainSentence = z.object({
  id: z.string(),
  textVersion: z.number(),
  state: z.enum(['waiting', 'done', 'failed']),
  translation: z.string().default(''),
  structure: z.string().default(''),
  words: z.array(explainWord),
  /** 拆开看意思就不对的几个词，例如 気が利く、give up */
  phrases: z.array(explainWord).default([]),
  grammar: z.array(grammarPoint),
  /** 分词认错的词。没有这一项的是以前解释的，或者没有认错的 */
  fixes: z.array(wordFix).optional(),
})
/** 一句的解释：译文、每个词在这一句里的意思、词组、结构、语法、认错的词 */
export const explained = explainSentence.pick({ translation: true, structure: true, words: true, phrases: true, grammar: true, fixes: true })
export const explainPack = z.object({ version: z.number(), chapter: z.string(), sentences: z.array(explainSentence) })

export const timingPack = z.object({
  version: z.number(),
  chapter: z.string(),
  duration: z.number(),
  /** 句子的编号 → 从第几秒开始。没有时间的句子不写 */
  starts: z.record(z.string(), z.number()),
  /** 后面接着一段原文里没有的声音时，这一句到第几秒结束。平时读到下一句开始 */
  ends: z.record(z.string(), z.number()).default({}),
  /** 这一章的时间是怎么来的。没写就和整份录音一样 */
  by: z.enum(['estimate', 'lyrics', 'align']).optional(),
})
const span = z.tuple([z.number(), z.number()])
/** 识别好的一小段录音。花钱换来的，存着就不用再识别 */
export const heardPack = z.object({
  version: z.number(),
  /** 管录音的第几秒到第几秒 */
  from: z.number(),
  to: z.number(),
  model: z.string(),
  /** 每个词，从第几秒到第几秒。前后各多几秒，和隔壁的重叠 */
  words: z.array(z.tuple([z.string(), z.number(), z.number()])),
  /** 没有人说话的地方 */
  pauses: z.array(span),
})
/** 问过的一句：录音里是不是在这里读的 */
export const askedPack = z.object({ version: z.number(), model: z.string(), here: z.boolean() })

/** 正文和解释合在一起以后的一个词 */
export const word = textWord.extend({ meaning: z.string().default(''), note: z.string().default('') })
/** 用户改过的一句，或者拆开后的一段 */
export const piece = z.object({
  id: z.string(),
  text: z.string(),
  translation: z.string(),
  structure: z.string(),
  words: z.array(word),
  phrases: z.array(explainWord).optional(),
  grammar: z.array(grammarPoint),
  /** 合并时从原来几句接过来的解释。不是用户写的，重新解释时换掉 */
  joined: explained.optional(),
  /** 原有字段始终保存简体中文。其他母语只保存解释，按位置对上共用的原文和词。 */
  byNative: z.record(z.string(), explained.extend({ joined: explained.optional() })).optional(),
})

export type PosCode = (typeof posCodes)[number]
export type TextWord = z.infer<typeof textWord>
export type TextSentence = z.infer<typeof textSentence>
export type TextMark = z.infer<typeof textMark>
export type TextBlock = z.infer<typeof textBlock>
export type ChapterKind = z.infer<typeof chapterKind>
export type OutlineChapter = z.infer<typeof outlineChapter>
export type Outline = z.infer<typeof outline>
export type FindPack = z.infer<typeof findPack>
export type TextPack = z.infer<typeof textPack>
export type ExplainPack = z.infer<typeof explainPack>
export type ExplainSentence = z.infer<typeof explainSentence>
/** 一本书里的人名地名怎么翻 */
export const namePack = z.object({
  version: z.number(),
  /** 数的时候有几章做好了 */
  chapters: z.number(),
  names: z.array(z.object({ text: z.string(), translation: z.string() })),
})
export type NamePack = z.infer<typeof namePack>
export type Explained = z.infer<typeof explained>
export type WordFix = z.infer<typeof wordFix>
export type TimingPack = z.infer<typeof timingPack>
export type HeardPack = z.infer<typeof heardPack>
export type GrammarPoint = z.infer<typeof grammarPoint>
export type Word = z.infer<typeof word>
export type Piece = z.infer<typeof piece>

/** 单词着色和列表分组用的五类：名、动、形、副、其他 */
export type WordClass = 'noun' | 'verb' | 'adjective' | 'adverb' | 'other'
export function wordClass(w: { pos: PosCode; type?: string | undefined }): WordClass {
  if (w.pos === 'NOUN' || (w.pos === 'PRON' && w.type !== 'relative')) return 'noun'
  if (w.pos === 'VERB') return 'verb'
  if (w.pos === 'ADJ') return 'adjective'
  if (w.pos === 'ADV' || w.pos === 'CCONJ' || w.pos === 'INTJ') return 'adverb'
  return 'other'
}
/** 助词、助动词这类只有语法作用的词 */
export const isFunctionWord = (w: { pos: PosCode }): boolean => ['ADP', 'PART', 'AUX', 'DET', 'PUNCT'].includes(w.pos)
