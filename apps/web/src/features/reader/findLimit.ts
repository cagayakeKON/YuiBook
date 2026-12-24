/** 只限制当前要排版的条数，不截断搜索结果。 */
export function findPage<T>(all: readonly T[], pages: number) {
  const batch = 100
  const rows = all.slice(0, batch * pages)
  return { rows, more: all.length > rows.length, batched: all.length > batch }
}
