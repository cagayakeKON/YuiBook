import type { Start } from './runs.ts'

/**
 * 量过的每一份：从多高的地方开始排，停在后面第几栏、多高的地方。
 *
 * 每一份自己分栏（runs.ts）。正文、版心、字号、注音都一样时，它怎么断只看从多高开始，和前面有几栏没有关系。
 * 所以同一份在两个地方量，只要开始的高度是同一个数，结果就一定一样，栏数加上去就行：
 * 从中间排起时量过的，整章从头排到那里时能接着用；没有排完就合上的书，再打开时也接着用。
 *
 * 高度差一点点都不算同一个：从中间排起的开头是随便定的，往前补的可能留了空（local.ts 的 fitBefore），
 * 多数时候对不上，对不上就照常再量一次。
 */
interface Was {
  top: number
  columns: number
  end: number
}
/** 一种排版最多记这么多种高度 */
const EACH = 4
/** 只留最近几种排版 */
const SHEETS = 6
const sheets = new Map<string, Was[][]>()

/** 记下第 n 份从 start 排起停在 end。memory 是哪本书、哪一章、哪种排版、正文的指纹 */
export function record(memory: string, n: number, start: Start, end: Start): void {
  const sheet = sheets.get(memory) ?? []
  sheets.delete(memory)
  sheets.set(memory, sheet)
  for (const old of sheets.keys()) if (sheets.size > SHEETS) sheets.delete(old)
  const mine = sheet[n]?.filter((x) => x.top !== start.top) ?? []
  sheet[n] = [...mine, { top: start.top, columns: end.column - start.column, end: end.top }].slice(-EACH)
}
/** 第 n 份从 start 排起会停在哪里。没有从同一个高度量过就不知道 */
export function recall(memory: string, n: number, start: Start): Start | undefined {
  const was = sheets.get(memory)?.[n]?.find((x) => x.top === start.top)
  return was && { column: start.column + was.columns, top: was.end }
}
/** 画出来的和记着的对不上：这种排版量过的都不算数 */
export const discard = (memory: string): boolean => sheets.delete(memory)
/** 仅供单测清理 */
export const clearMeasured = (): void => sheets.clear()
