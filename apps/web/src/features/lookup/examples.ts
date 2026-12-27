import { type LookupResult, lookupResult } from '@yuibook/shared'
import { z } from 'zod'
import { contentStore } from '../../data/index.ts'
import { attempt } from '../../errors.ts'
import notice from './notice.jpg?inline'

/** 历史和收藏只存原来的短路径，显示时再换成页面自带的图片。 */
export const examplePicture = (path: string): string => (path === '/images/notice.jpg' ? notice : path)

const loaded = new Map<string, LookupResult[]>()
const examples = z
  .array(lookupResult)
  .length(4)
  .refine((items) => ['word', 'phrase', 'sentence', 'image'].every((kind) => items.some((item) => item.kind === kind && item.meaning && item.followUps.length && item.followUps.every((f) => f.question && f.answer))))
const read = (native: string) => attempt(async () => examples.parse(await contentStore.examples(native)).map((result) => ({ ...result, explainLang: native })), { area: 'lookup', code: 'lookup.examples', level: 'warning', recovering: true })
const loading = new Map<string, ReturnType<typeof read>>()
/** 按原文查询时才读取预置答案。读取失败必须中止查询，避免误发付费请求。 */
export async function loadExamples(native: string): Promise<LookupResult[]> {
  const cached = loaded.get(native)
  if (cached) return cached
  const pending = loading.get(native) ?? read(native)
  loading.set(native, pending)
  const result = await pending
  loading.delete(native)
  if (!result.ok) throw result.error
  loaded.set(native, result.value)
  return result.value
}
