import { type LookupResult, lookupResult } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { contentStore } from '../../data/index.ts'

let loading: Promise<LookupResult[]> | null = null
let loaded: LookupResult[] = []
/** 四个例子：单词、短语、句子、图片。说明查询能做什么，不用联网 */
export const loadExamples = (): Promise<LookupResult[]> => {
  loading ??= contentStore.examples('zh-Hans').then((v) => {
    loaded = z.array(lookupResult).parse(v)
    return loaded
  })
  return loading
}
export function useExamples(): LookupResult[] {
  const [list, setList] = useState(loaded)
  useEffect(() => {
    void loadExamples().then(setList, () => undefined)
  }, [])
  return list
}
