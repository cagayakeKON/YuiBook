import { type LookupResult, lookupResult } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { contentStore } from '../../data/index.ts'
import { attempt } from '../../errors.ts'
import notice from './notice.jpg?inline'
import noticeWide from './notice-wide.jpg?inline'

/** 历史和收藏只存原来的短路径，显示时再换成页面自带的图片。 */
export { noticeWide }
export const examplePicture = (path: string): string => (path === '/images/notice.jpg' ? notice : path)

const loaded = new Map<string, LookupResult[]>()
const examples = z
  .array(lookupResult)
  .length(4)
  .refine((items) => ['word', 'phrase', 'sentence', 'image'].every((kind) => items.some((item) => item.kind === kind && item.meaning && item.followUps.length && item.followUps.every((f) => f.question && f.answer))))
const read = (native: string) => attempt(async () => examples.parse(await contentStore.examples(native)).map((result) => ({ ...result, explainLang: native })), { area: 'lookup', code: 'lookup.examples', level: 'warning', recovering: true })
const loading = new Map<string, ReturnType<typeof read>>()
/** 展示示例失败可以暂时空着。决定是否请求 AI 时，读取失败必须中止查询。 */
export async function loadExamples(native: string, strict = false): Promise<LookupResult[]> {
  const cached = loaded.get(native)
  if (cached) return cached
  const pending = loading.get(native) ?? read(native)
  loading.set(native, pending)
  const result = await pending
  loading.delete(native)
  if (result.ok) {
    loaded.set(native, result.value)
    return result.value
  }
  if (strict) throw result.error
  return []
}
export function useExamples(native: string): LookupResult[] {
  const [list, setList] = useState<LookupResult[]>(() => loaded.get(native) ?? [])
  useEffect(() => {
    let current = true
    void loadExamples(native).then((list) => {
      if (current) setList(list)
    })
    return () => {
      current = false
    }
  }, [native])
  return list[0]?.explainLang === native ? list : (loaded.get(native) ?? [])
}
