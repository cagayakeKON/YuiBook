import { closeToast, createDialogStore } from '../../ui/index.ts'
import type { Kind } from './plan.ts'

export interface Prepare {
  bookId: string
  /** 从哪一章打开的。没有就是正在读的那一章 */
  chapterId?: string
  /** 先选上哪一样，没有就是解释 */
  kind?: Kind
}
export const dialog = createDialogStore<Prepare>()
/** 打开“提前准备”的窗口 */
export function openPrepare(value: Prepare): void {
  closeToast()
  dialog.open(value)
}
