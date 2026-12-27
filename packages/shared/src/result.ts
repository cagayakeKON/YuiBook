import { z } from 'zod'
import { grammarPoint, grammarTag } from './content.ts'

export const resultKinds = ['word', 'phrase', 'sentence', 'image', 'grammar'] as const

/** 查询结果里拆开的一个词 */
export const resultPart = z.object({
  text: z.string(),
  reading: z.string().optional(),
  meaning: z.string().default(''),
  lemma: z.string(),
  ...grammarTag,
})

/** 一次查询的结果。AI 的回答、示例、自己写的，都是这一种格式 */
export const lookupResult = z.object({
  kind: z.enum(resultKinds),
  lang: z.string(),
  /** 查询时使用的解释语言。旧版未记录，一律按简体中文读 */
  explainLang: z.string().optional(),
  query: z.string(),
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
  lines: z.array(z.object({ text: z.string(), meaning: z.string(), box: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional() })).default([]),
  followUps: z.array(z.object({ question: z.string(), answer: z.string().default('') })).default([]),
  /** 用户放进来的图片，缩小后的 */
  image: z.string().optional(),
  ...grammarTag,
})

export type ResultKind = (typeof resultKinds)[number]
export type ResultPart = z.infer<typeof resultPart>
export type LookupResult = z.infer<typeof lookupResult>
