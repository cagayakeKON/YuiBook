import { type LookupResult, lookupResult } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { contentStore } from '../../data/index.ts'
import { attempt } from '../../errors.ts'

let loading: Promise<LookupResult[]> | null = null
let loaded: LookupResult[] = []
/** 四个例子：单词、短语、句子、图片。说明查询能做什么，不用联网 */
export const loadExamples = (): Promise<LookupResult[]> => {
  loading ??= attempt(async () => z.array(lookupResult).parse(await contentStore.examples('zh-Hans')), { area: 'lookup', code: 'lookup.examples', level: 'warning', recovering: true }).then((result) => {
    if (result.ok) loaded = result.value
    else loading = null
    return loaded
  })
  return loading
}
export function useExamples(): LookupResult[] {
  const [list, setList] = useState(loaded)
  useEffect(() => {
    void loadExamples().then(setList)
  }, [])
  return list
}
