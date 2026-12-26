/** 方向键走到第几条。排成几栏时，上下留在同一栏里；下面那一行没有这么多，就到最后一条。走不动是 null */
export function step(key: string, at: number, columns: number, total: number): number | null {
  const next = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + columns, ArrowUp: at - columns }[key]
  if (next === undefined || next < 0) return null
  if (next < total) return next
  // 已经在最后一行了，不往旁边跑
  return key === 'ArrowDown' && Math.floor(at / columns) < Math.floor((total - 1) / columns) ? total - 1 : null
}
