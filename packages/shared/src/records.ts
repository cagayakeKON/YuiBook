import { z } from 'zod'
import { grammarTag, piece } from './content.ts'
import { lookupResult } from './result.ts'

/**
 * 用户的数据。每条记录都带格式版本 v；旧版应用看到更大的 v 只显示、不改。
 * 看不懂的字段原样留着，所以都用 looseObject。
 */
const base = {
  id: z.string(),
  v: z.literal(1).default(1),
  /** 什么时候改的。自带的示例是 0，所以真的操作总比它新 */
  updatedAt: z.number(),
  /** 谁加的，例如 Claude。没有这一项就是用户自己 */
  by: z.string().optional(),
  appId: z.string().optional(),
}

export const shapes = ['sunny', 'arch', 'star', 'round', 'gem', 'clover', 'flower', 'penta', 'squircle', 'pebble'] as const

/** 一本书长什么样。seed：[主色, 亮色的色相, 亮色的明度] */
export const bookLook = z.object({
  seed: z.tuple([z.string(), z.number().nullable(), z.number().nullable()]),
  shape: z.enum(shapes),
  /** 画里最有代表性的一块：[中心 x, 中心 y, 看多大] */
  focus: z.tuple([z.number(), z.number(), z.number()]).nullable().default(null),
  /** 书名写在封面的上面还是下面，避开画里的主角 */
  title: z.enum(['top', 'bottom']).default('top'),
})
export const bookCover = z.object({
  /** art 自带的画；image 用户上传的；title 只用书名 */
  kind: z.enum(['art', 'image', 'title']),
  image: z.string().default(''),
})
export const audioTrack = z.object({
  id: z.string(),
  name: z.string(),
  file: z.string(),
  duration: z.number(),
  /** 每句的时间是怎么来的：按长短估计、来自歌词、和录音对齐过。以前存的没有这一项 */
  timing: z.enum(['estimate', 'lyrics', 'align']).optional(),
})

export const bookRecord = z.looseObject({
  ...base,
  title: z.string(),
  volume: z.string().max(4).optional(),
  volumeGuess: z.object({ title: z.string(), value: z.string().max(4) }).optional(),
  section: z.string().default(''),
  author: z.string().default(''),
  lang: z.string(),
  explainLang: z.string(),
  chapters: z.array(z.string()),
  look: bookLook,
  cover: bookCover,
  audio: audioTrack.nullable().default(null),
  /** 只写录音或 AI。读取到旧的 system 值时，首次生成前须明确同意，禁止自动预读 */
  voice: z.enum(['recording', 'ai', 'system']).default('recording'),
  /** 这本书另选的朗读声音。没有就用设置里的 */
  speech: z.object({ voice: z.string() }).nullish(),
  sample: z.boolean().default(false),
  addedAt: z.number(),
  removedAt: z.number().nullable().default(null),
})

/** readAt 是位置什么时候变的，on 是在哪种设备上读到的。只是打开一下，位置不算新的 */
export const progressRecord = z.looseObject({ ...base, sentenceId: z.string().nullable(), anchorText: z.string().nullable().optional(), openedAt: z.number(), readAt: z.number().optional(), on: z.string().optional() })

/** 书签：读到哪一句时夹的。text 是那时的原文，那一章没有读进来时也认得出是哪里 */
export const bookmarkRecord = z.looseObject({ ...base, bookId: z.string(), sentenceId: z.string(), text: z.string().default(''), createdAt: z.number() })

export const favoriteKinds = ['word', 'sentence', 'grammar'] as const
const favoriteContext = z.object({
  explainLang: z.string().optional(),
  meaning: z.string().default(''),
  detail: z.string().default(''),
  sentence: z.object({ text: z.string(), translation: z.string() }).nullable().default(null),
  manual: z.boolean().optional(),
  /** 出处：书里的哪一句、从查询里存的、自己加的 */
  source: z.discriminatedUnion('from', [
    z.object({ from: z.literal('book'), bookId: z.string(), title: z.string(), sentenceId: z.string(), slot: z.number().int().nonnegative().optional() }),
    z.object({ from: z.literal('lookup'), image: z.string().optional(), parent: z.string().optional(), index: z.number().int().nonnegative().optional(), slot: z.number().int().nonnegative().optional() }),
    z.object({ from: z.literal('own') }),
  ]),
  /** 从查询里存的，留着完整的结果 */
  result: lookupResult.nullable().default(null),
  /** 用户自己改过的意思和读音，比书里的优先 */
  own: z.object({ meaning: z.string().optional(), reading: z.string().optional() }).default({}),
})
export type FavoriteContext = z.infer<typeof favoriteContext>
export const favoriteRecord = z.looseObject({
  ...base,
  kind: z.enum(favoriteKinds),
  lang: z.string(),
  text: z.string(),
  reading: z.string().default(''),
  ...grammarTag,
  ...favoriteContext.shape,
  /** 第一处直接用于列表摘要。其余出处仅存各自的解释，不重复标签、笔记或文件。 */
  otherSources: z.array(favoriteContext).optional(),
  tags: z.array(z.string()).default([]),
  /** 笔记什么时候改的。另一台设备删了收藏，这边刚写过笔记，就不删 */
  notedAt: z.number().optional(),
  /** 同一单词的所有出处共用，旧记录默认未标记。 */
  review: z.boolean().optional(),
  createdAt: z.number(),
  sample: z.boolean().default(false),
})

/** 笔记，编号和它写在哪条收藏上相同。others 是别的设备上同时写的，等用户选 */
export const noteRecord = z.looseObject({ ...base, text: z.string(), others: z.array(z.string()).optional(), otherAuthors: z.array(z.object({ text: z.string(), by: z.string(), appId: z.string().optional() })).optional() })
export const tagRecord = z.looseObject({ ...base, name: z.string(), order: z.number() })

/** 一个结果是从哪里来的。书里的词和句子只记位置，打开时重新取 */
export const resultRef = z.discriminatedUnion('type', [
  /** loose 是另外查的，那一句只是书里的一处，不是从那里点进来的 */
  z.object({ type: z.literal('word'), lang: z.string(), lemma: z.string(), reading: z.string().optional(), slot: z.number().int().nonnegative().optional(), bookId: z.string().optional(), sentenceId: z.string().optional(), loose: z.boolean().optional() }),
  z.object({ type: z.literal('sentence'), bookId: z.string(), sentenceId: z.string() }),
  z.object({ type: z.literal('grammar'), id: z.string(), bookId: z.string().optional(), sentenceId: z.string().optional() }),
  z.object({ type: z.literal('favorite'), id: z.string(), key: z.string().optional() }),
  z.object({ type: z.literal('free'), result: lookupResult, saved: z.boolean().optional() }),
])
export const lookupRecord = z.looseObject({
  ...base,
  lang: z.string(),
  explainLang: z.string().optional(),
  /** 位置引用的原解释。书改用别的解释语言时，可按原语言重看 */
  snapshot: lookupResult.optional(),
  query: z.string(),
  meaning: z.string(),
  ref: resultRef,
  /** 最近一次是什么时候查的。以前存的没有，用 updatedAt */
  lookedAt: z.number().optional(),
})

/**
 * 对原文的修改，叠在内容包上面。编号是它盖住的第一句。
 * covers 是它盖住的原句（合并时有好几句），pieces 是现在的样子：空的就是删掉了，多个就是拆开了。
 */
export const editRecord = z.looseObject({
  ...base,
  bookId: z.string(),
  sentenceId: z.string(),
  covers: z.array(z.string()),
  pieces: z.array(piece),
})
export const timingEditRecord = z.looseObject({
  ...base,
  bookId: z.string(),
  audioId: z.string(),
  sentenceId: z.string(),
  start: z.number(),
})
/** 点过的词。现在没有画面，以后的复习要用 */
export const wordRecord = z.looseObject({
  ...base,
  lang: z.string(),
  lemma: z.string(),
  reading: z.string(),
  count: z.number(),
  bookId: z.string(),
  sentenceId: z.string(),
})

/** 设置。编号 all 的那一条所有设备一样；和屏幕大小有关的按设备的种类各一条：ipad、phone、computer。只有自己换过的几项 */
export const settingsRecord = z.looseObject({ ...base, values: z.record(z.string(), z.unknown()).default({}) })

export const recordSchemas = {
  books: bookRecord,
  progress: progressRecord,
  bookmarks: bookmarkRecord,
  favorites: favoriteRecord,
  notes: noteRecord,
  tags: tagRecord,
  lookups: lookupRecord,
  edits: editRecord,
  timing_edits: timingEditRecord,
  words: wordRecord,
  settings: settingsRecord,
}
export type CollectionName = keyof typeof recordSchemas
export type RecordOf = { [K in CollectionName]: z.infer<(typeof recordSchemas)[K]> }

const isFields = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
function filled(value: unknown, full: unknown): unknown {
  if (Array.isArray(value) && Array.isArray(full)) return value.map((x, i) => filled(x, full[i]))
  if (!isFields(value) || !isFields(full)) return value
  return { ...value, ...Object.fromEntries(Object.entries(full).map(([k, v]) => [k, k in value ? filled(value[k], v) : v])) }
}
/**
 * 读一条从别处来的记录：缺的项用默认值补上，看不懂的项原样留着，里面几层的也是。
 * 格式不对，或者是更新的版本写的，就是 null。
 */
export function readRecord<K extends CollectionName>(collection: K, value: unknown): RecordOf[K] | null {
  const read = recordSchemas[collection].safeParse(value)
  return read.success ? (filled(value, read.data) as RecordOf[K]) : null
}

export type ShapeName = (typeof shapes)[number]
export type BookLook = z.infer<typeof bookLook>
export type BookCover = z.infer<typeof bookCover>
export type AudioTrack = z.infer<typeof audioTrack>
export type BookRecord = RecordOf['books']
export type FavoriteKind = (typeof favoriteKinds)[number]
export type FavoriteRecord = RecordOf['favorites']
export type EditRecord = RecordOf['edits']
export type ProgressRecord = RecordOf['progress']
export type LookupRecord = RecordOf['lookups']
export type ResultRef = z.infer<typeof resultRef>

/** 生成前由服务端占用档位，选出的原句和计数分开同步，迟到的低档位不能覆盖高档位。 */
export const quoteRequest = z.object({ bookId: z.string().min(1).max(160), level: z.number().int().min(1).max(10), max: z.union([z.literal(1), z.literal(5), z.literal(10)]) }).refine((x) => x.level <= x.max)
export const quoteBudget = z.object({ high: z.number().int().min(0).max(10), count: z.number().int().min(0).max(10) })
export const quoteGrant = quoteBudget.extend({ granted: z.boolean() })
export const quoteBudgetKey = (bookId: string) => 'quote-budget/' + bookId
export const quoteLineKey = (bookId: string, level: number) => 'quote-line/' + level + '/' + bookId
