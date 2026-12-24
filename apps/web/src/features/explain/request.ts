import { useState } from 'react'
import type { Book } from '../../data/index.ts'

interface Request {
  action: object | number
  native: string | undefined
  allowed: boolean
}

/** 只有新一次点句、选字、打开查询才可发起请求。切换语言、切回、重读完成都不是一次点击。 */
export function requestFor(before: Request | null, action: Request['action'], native: string | undefined, failed = false): Request {
  const same = before && before.action === action
  const allowed = !failed && (!same || (before.allowed && before.native === native))
  return same && before.native === native && before.allowed === allowed ? before : { action, native, allowed }
}

export function useAutoAsk(action: Request['action'], book?: Book): boolean {
  const native = book?.record.explainLang
  const failed = book?.explanationState === 'failed'
  const [before, setBefore] = useState(() => requestFor(null, action, native, failed))
  const next = requestFor(before, action, native, failed)
  if (next !== before) setBefore(next)
  return next.allowed
}
