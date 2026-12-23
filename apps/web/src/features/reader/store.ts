import { chapterOf } from '@yuibook/shared'
import { create } from 'zustand'

/** 一句话，或者其中的一个词 */
export interface Spot {
  id: string
  word: number | null
}
export interface Selection {
  /** 从哪一句开始选的 */
  id: string
  words: { sentence: number; n: number }[]
  text: string
  /** 选中的字在屏幕上的位置，解释显示在它旁边 */
  rects: { left: number; right: number; top: number; bottom: number }[]
}
/** 目录和书签是同一个面板的两页 */
export type Pop = 'settings' | 'sound' | 'find' | 'contents' | 'bookmarks'
export interface ReaderState {
  /** 停在哪一句。null 是还在扉页 */
  at: string | null
  /** 显示的是哪一章。null 是正文的第一章 */
  chapter: string | null
  /** 刚翻到这一章：停在开头还是结尾。停好以后就清掉 */
  edge: 'start' | 'end' | null
  /** 解析开着的是哪一句，标出其中哪个词 */
  open: Spot | null
  /** 横屏的解析放在左边：点的是右边那一页，这样点的词不动 */
  mirrored: boolean
  /** 用户自己翻过、滚过了 */
  moved: boolean
  /** 正文的最后一句看完了 */
  ended: boolean
  /** 重新排版时跟着它走：最后点的那个词还在眼前。翻页以后就不跟了 */
  anchor: Spot | null
  pop: Pop | null
  selection: Selection | null
  /** 要在解析里写笔记。每要一次加一，光标就再放进去一次 */
  noting: number
  correcting: boolean
  lookingUp: boolean
  /** 句子的菜单 */
  menu: { id: string; place: { el: HTMLElement } | { x: number; y: number } } | null
}
const START: ReaderState = { at: null, chapter: null, edge: null, open: null, mirrored: false, moved: false, ended: false, anchor: null, pop: null, selection: null, noting: 0, correcting: false, lookingUp: false, menu: null }
export const useReader = create<ReaderState>(() => START)
const { setState: set, getState: get } = useReader

const QUIET = { pop: null, selection: null } as const
export const reader = {
  enter: (at: string | null) => set({ ...START, at, chapter: at && chapterOf(at) }),
  /** 读到这里了 */
  place: (at: string | null) => (get().at !== at || get().edge) && set({ at, edge: null, ...(at ? { chapter: chapterOf(at) } : {}) }),
  /** 翻到另一章 */
  turnTo: (chapter: string, edge: 'start' | 'end') => set({ ...QUIET, at: null, open: null, anchor: null, noting: 0, chapter, edge }),
  mirror: (mirrored: boolean) => get().mirrored !== mirrored && set({ mirrored }),
  move: () => get().moved || set({ moved: true }),
  end: (ended: boolean) => get().ended !== ended && set({ ended }),
  /** 用户自己翻了页，不再跟着刚才点的词 */
  leave: () => get().anchor && set({ anchor: null }),
  open: (id: string, word: number | null = null) => set((s) => ({ ...QUIET, at: id, chapter: chapterOf(id), edge: null, open: { id, word }, anchor: { id, word }, noting: s.open?.id === id ? s.noting : 0 })),
  /** 去书里的另一处，只是过去，不点开 */
  goTo: (id: string) => set({ ...QUIET, at: id, chapter: chapterOf(id), edge: null, open: null, anchor: { id, word: null }, noting: 0 }),
  close: () => set({ ...QUIET, open: null, noting: 0 }),
  /** 收起所有小面板 */
  quiet: () => (get().pop || get().selection) && set(QUIET),
  show: (pop: Pop) => set({ selection: null, pop }),
  toggle: (pop: Pop) => set((s) => ({ selection: null, pop: s.pop === pop ? null : pop })),
  select: (selection: Selection) => set({ pop: null, selection }),
  note: () => set((s) => ({ noting: s.noting + 1 })),
  correct: (correcting: boolean) => set({ ...QUIET, correcting }),
  lookUp: (lookingUp: boolean) => set({ ...QUIET, lookingUp }),
  menu: (menu: ReaderState['menu']) => set({ menu }),
}
