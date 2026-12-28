/** 主窗口这一页现在在用谁的哪一套。页面一重新打开就作废，等它再说一次 */
export interface Scope {
  space: string
  server: string
  account: string
  servers: readonly string[]
}
let scope: Scope | null = null
const listeners = new Set<(now: Scope | null, old: Scope | null) => void>()

export const scopeNow = (): Scope | null => scope
export function setScope(next: Scope | null): void {
  const old = scope
  scope = next
  if (old?.space === next?.space && old?.server === next?.server && old?.account === next?.account) return
  for (const f of listeners) f(next, old)
}
export const onScope = (fn: (now: Scope | null, old: Scope | null) => void): void => void listeners.add(fn)
/** 只有现在这一套能动。不对就不做，也不说原因 */
export function requireSpace(space: string): Scope {
  if (!scope || scope.space !== space) throw new Error('space.changed')
  return scope
}
