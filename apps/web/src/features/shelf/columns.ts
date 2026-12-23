/** 封面一排放几本：宽度合适，而且最后一排尽量不留空 */
export function shelfColumns(width: number, count: number, narrow: boolean): { columns: number; gap: number } {
  const gap = narrow ? 16 : width < 1400 ? 24 : 36
  const n = Math.max(4, count)
  const least = Math.ceil((width + gap) / (270 + gap))
  const most = Math.max(least, Math.floor((width + gap) / (132 + gap)))
  let columns = Math.max(1, least)
  let best = Number.POSITIVE_INFINITY
  for (let c = Math.max(1, least); c <= most; c++) {
    const used = Math.min(c, n)
    const empty = n % used ? (used - (n % used)) / used : 0
    const score = empty + Math.abs(Math.log(((width + gap) / used - gap) / 185)) * 0.35
    if (score < best) {
      best = score
      columns = used
    }
  }
  return { columns, gap }
}
