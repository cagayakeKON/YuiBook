import { z } from 'zod'
import { nameHere } from './space.ts'

/**
 * 每本书上次眼前的那一页。只是这台设备上的几个数字，不同步：换一台设备，排版就不一样了。
 * 打开书时靠它先只画这一页，不用等整章排完。丢了也没关系，只是文字晚一点出来。
 */
const lastPage = z.object({
  /** 排版和这一章的字数。有一样变了就不能用 */
  look: z.string(),
  chapter: z.string(),
  /** 在这一页上开头的句子，从第几句到第几句（含） */
  first: z.number(),
  last: z.number(),
  /** 这一页上有第几块到第几块（不含） */
  from: z.number(),
  to: z.number(),
  /** 第一块从哪一页、哪一栏、多高的地方开始 */
  page: z.number(),
  column: z.number(),
  top: z.number(),
  pages: z.number(),
})
export type LastPage = z.infer<typeof lastPage>

const KEY = nameHere('yuibook.lastPages')
/** 只留最近读的几本 */
const KEPT = 30
const readAll = (): [string, unknown][] => {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(all) ? all.filter((x): x is [string, unknown] => Array.isArray(x) && typeof x[0] === 'string') : []
  } catch {
    return []
  }
}
export function lastPageOf(bookId: string): LastPage | null {
  const found = lastPage.safeParse(readAll().find(([id]) => id === bookId)?.[1])
  return found.success ? found.data : null
}
export function keepLastPage(bookId: string, page: LastPage): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([[bookId, page], ...readAll().filter(([id]) => id !== bookId)].slice(0, KEPT)))
  } catch {
    // 存不下就算了，下次打开时文字晚一点出来
  }
}
