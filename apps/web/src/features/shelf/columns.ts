/** 封面最合适的宽度，和为了排得整齐可以差多少 */
const COVER = 175
const [SMALLEST, LARGEST] = [140, 230]
/** 再宽就太大了，至少要排这么多本 */
const WIDEST = 270

/**
 * 封面一排放几本：看宽度。这样书多一本少一本，封面大小也不变。
 * 只有一两排的时候，最后一排空着很显眼，多一本或者少一本刚好排满，就排满。
 */
export function shelfColumns(width: number, count: number, narrow: boolean): { columns: number; gap: number } {
  const gap = narrow ? 16 : width < 1400 ? 24 : 36
  const n = Math.max(4, count)
  const cover = (columns: number) => (width + gap) / columns - gap
  const least = Math.max(1, Math.ceil((width + gap) / (WIDEST + gap)))
  const off = (columns: number) => (cover(columns) > 0 ? Math.abs(Math.log(cover(columns) / COVER)) : Number.POSITIVE_INFINITY)
  let fit = least
  while (off(fit + 1) < off(fit)) fit++
  if (n <= fit) return { columns: n, gap }
  const full = [fit, fit + 1, fit - 1].find((c) => c >= least && n % c === 0 && n <= c * 2 && cover(c) >= SMALLEST && cover(c) <= LARGEST)
  return { columns: full ?? fit, gap }
}
