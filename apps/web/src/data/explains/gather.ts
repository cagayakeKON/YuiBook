import type { Change } from './index.ts'
import type { ExplainRow } from './row.ts'

export interface Gather {
  add(change: Change): void
  /** 攒着的马上交出去 */
  now(): void
}
/**
 * 做一章时一秒来好几句，每来一句都重算整本书太浪费：第一句马上给，后面的攒一会儿一起给。
 * 同一句前后变了几次，只看最后一次。
 */
export function gather(apply: (change: Change) => void, wait: number): Gather {
  const waiting = new Map<string, ExplainRow | null>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const now = () => {
    if (!waiting.size) return
    const all = [...waiting]
    waiting.clear()
    apply({ put: all.flatMap(([, r]) => (r ? [r] : [])), gone: all.flatMap(([key, r]) => (r ? [] : [key])) })
  }
  return {
    now,
    add({ put, gone }) {
      for (const key of gone) waiting.set(key, null)
      for (const r of put) waiting.set(r.key, r)
      if (timer) return
      now()
      timer = setTimeout(() => {
        timer = null
        now()
      }, wait)
    },
  }
}
