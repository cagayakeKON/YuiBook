import { create } from 'zustand'
import { nameHere } from './space.ts'

/**
 * 电脑和横屏平板上，解释里的词语排一栏还是两栏。和收藏的栏数没有关系。
 * 用户选了哪个就一直是哪个，换句子、换宽度、重新打开都不变，也不因为词长就替他改。
 * 只记在这台设备上，不同步：一台屏幕宽，一台屏幕窄，不一定要一样。
 */
export type WordColumns = 1 | 2
const KEY = nameHere('yuibook.wordColumns')
const read = (): WordColumns => {
  try {
    return localStorage.getItem(KEY) === '1' ? 1 : 2
  } catch {
    return 2
  }
}
export const useWordColumns = create<{ columns: WordColumns }>(() => ({ columns: read() }))
export function setWordColumns(columns: WordColumns): void {
  useWordColumns.setState({ columns })
  try {
    localStorage.setItem(KEY, `${columns}`)
  } catch {
    // 存不下就只管这一次，下次打开又是两栏
  }
}
