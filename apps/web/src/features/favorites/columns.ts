import type { FavoriteColumns, FavoriteLayout } from '../../data/index.ts'

/** 列表至少这么宽，才排得下两栏、三栏 */
const ROOM = { two: 535, three: 690 } as const
/** 旁边放得下详情：左右两块都还读得顺 */
export const BESIDE = '(min-width:740px)'
/** 旁边的详情有多宽。样式里也照这个写 */
export const PANE = { least: 321, share: 0.4, most: 440, gap: 15 } as const
export const paneWidth = (body: number): number => Math.min(PANE.most, Math.max(PANE.least, body * PANE.share))

/**
 * 现在排几栏：照选的排，放不下就少排几栏，选的数目不改。手机上选了两栏就一直是两栏。
 * room 是列表和详情一共多宽，还没有量到是 0，先照选的排。
 */
export function shownColumns(chosen: FavoriteColumns, layout: FavoriteLayout, room: number, beside: boolean): FavoriteColumns {
  if (layout === 'phone' || !room) return chosen
  const list = room - (beside ? paneWidth(room) + PANE.gap : 0)
  return Math.min(chosen, list >= ROOM.three ? 3 : list >= ROOM.two ? 2 : 1) as FavoriteColumns
}
