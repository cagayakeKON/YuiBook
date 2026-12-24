/** 一个账号有了变化，告诉开着的每一台设备。只说有变化，不带内容 */
export function createBell() {
  const ears = new Map<string, Set<() => void>>()
  return {
    listen(account: string, wake: () => void): () => void {
      const mine = ears.get(account) ?? new Set()
      ears.set(account, mine.add(wake))
      return () => {
        mine.delete(wake)
        if (!mine.size && ears.get(account) === mine) ears.delete(account)
      }
    },
    ring(account: string): void {
      for (const wake of [...(ears.get(account) ?? [])]) wake()
    },
  }
}
export type Bell = ReturnType<typeof createBell>
