import { z } from 'zod'
import { grammarPoint, grammarTag, syntax } from './content.ts'

export const resultKinds = ['word', 'phrase', 'sentence', 'image', 'grammar'] as const

/** 查询结果里拆开的一个词 */
export const resultPart = z.object({
  text: z.string(),
  reading: z.string().optional(),
  meaning: z.string().default(''),
  lemma: z.string(),
  note: z.string().optional(),
  lemmaReading: z.string().optional(),
  start: z.number().int().nonnegative().optional(),
  ...grammarTag,
})

/** 图片中的语义句和文字查询共享的解释。位置只表示文本顺序，不是图片坐标。 */
const learning = {
  syntax: syntax.optional().catch(undefined),
  parts: z.array(resultPart).optional(),
  grammar: z.array(grammarPoint.partial({ id: true })).optional(),
  note: z.string().optional(),
}
export const resultSentence = z.object({ text: z.string(), meaning: z.string(), ...learning })
export type ResultSentence = z.infer<typeof resultSentence>
export const itemOrigin = z.object({
  image: z.string().optional(),
  text: z.string(),
  translation: z.string(),
  index: z.number().int().nonnegative(),
  slot: z.number().int().nonnegative().optional(),
})

/** 一次查询的结果。AI 的回答、示例、自己写的，都是这一种格式 */
export const lookupResult = z.object({
  kind: z.enum(resultKinds),
  lang: z.string(),
  /** 查询时使用的解释语言。旧版未记录，一律按简体中文读 */
  explainLang: z.string().optional(),
  query: z.string(),
  syntax: learning.syntax,
  origin: itemOrigin.optional(),
  reading: z.string().default(''),
  meaning: z.string(),
  note: z.string().default(''),
  parts: z.array(resultPart).default([]),
  /** uses 是这个意思时的用法：transitive、intransitive、countable、uncountable。以前查的没有 */
  senses: z.array(z.object({ meaning: z.string(), text: z.string(), translation: z.string(), uses: z.array(z.string()).optional() })).default([]),
  related: z.array(z.object({ text: z.string(), reading: z.string(), meaning: z.string(), example: z.string().optional(), translation: z.string().optional() })).default([]),
  /** 手机收藏详情主动补查的词条。旧卡片、普通查询可以没有这些字段。 */
  collocations: z.array(z.object({ text: z.string(), meaning: z.string() })).optional(),
  formation: z.string().optional(),
  grammar: z.array(grammarPoint.partial({ id: true })).default([]),
  lines: z.array(resultSentence).default([]),
  followUps: z.array(z.object({ question: z.string(), answer: z.string().default('') })).default([]),
  /** 用户放进来的图片，缩小后的 */
  image: z.string().optional(),
  ...grammarTag,
})

export type ResultKind = (typeof resultKinds)[number]
export type ResultPart = z.infer<typeof resultPart>
export type LookupResult = z.infer<typeof lookupResult>

/** 普通重查只覆盖返回的字段，不让已生成的学习内容被简版词条擦掉。 */
export function preserveStudy(next: LookupResult, previous: LookupResult | null | undefined): LookupResult {
  if (!previous || previous.kind !== next.kind || previous.lang !== next.lang || previous.query !== next.query || (previous.explainLang && next.explainLang && previous.explainLang !== next.explainLang) || previous.image !== next.image) return next
  return {
    ...next,
    ...(next.collocations === undefined && previous.collocations !== undefined && { collocations: previous.collocations }),
    ...(!next.formation && previous.formation && { formation: previous.formation }),
    ...(!next.syntax?.length && previous.syntax?.length && { syntax: previous.syntax }),
    ...(!next.note && previous.note && { note: previous.note }),
    ...(!next.senses.length && previous.senses?.length && { senses: previous.senses }),
    ...(!next.related.length && previous.related?.length && { related: previous.related }),
    ...(!next.grammar.length && previous.grammar?.length && { grammar: previous.grammar }),
    ...(!next.parts.length && previous.parts?.length && { parts: previous.parts }),
  }
}
