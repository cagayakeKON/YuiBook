import { chapterOf } from '@yuibook/shared'
import { create } from 'zustand'
import type { Box } from './placing.ts'

export interface Pointed {
  x: number
  y: number
  by: 'touch' | 'mouse'
}
/** 一句话，或者其中的一个词 */
export interface Spot {
  id: string
  word: number | null
}
/** 解析开着的那一句。选中的是词组时，phrase 是它从第几个字开始 */
export interface Opened extends Spot {
  phrase?: number
}
export interface Selection {
  /** 从哪一句开始选的 */
  id: string
  words: { sentence: number; n: number }[]
  text: string
  /** 选中的字和它的注音在屏幕上的位置，解释显示在它旁边 */
  rects: Box[]
  /** 手指或鼠标在哪里，用什么选的 */
  at?: Pointed | undefined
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
  actions: (Spot & Pick<Selection, 'rects' | 'at'>) | null
  open: Opened | null
  /** 点开一句时加一。连续朗读自己走到下一句不算 */
  openTurn: number
  /** 用户自己翻过、滚过了 */
  moved: boolean
  /** 正文的最后一句看完了 */
  ended: boolean
  /** 重新排版时跟着它走：最后点的那个词还在眼前。翻页以后就不跟了 */
  anchor: Spot | null
  /** 键盘或只定位的正文搜索高亮。书签只定位，不点亮。 */
  highlight: string | null
  pop: Pop | null
  selection: Selection | null
  /** 要在解析里写笔记。每要一次加一，光标就再放进去一次 */
  noting: number
  correcting: boolean
  correctAt?: number | null
  lookingUp: boolean
  /** 句子的菜单 */
  menu: { id: string; place: { el: HTMLElement } | { x: number; y: number } } | null
}
const START: ReaderState = { at: null, chapter: null, edge: null, actions: null, open: null, openTurn: 0, moved: false, ended: false, anchor: null, highlight: null, pop: null, selection: null, noting: 0, correcting: false, correctAt: null, lookingUp: false, menu: null }
export const useReader = create<ReaderState>(() => START)
const { setState: set, getState: get } = useReader

const QUIET = { pop: null, selection: null, actions: null } as const
export const reader = {
  enter: (at: string | null) => set({ ...START, at, chapter: at && chapterOf(at), anchor: at ? { id: at, word: null } : null }),
  /** 读到这里了 */
  place: (at: string | null) => (get().at !== at || get().edge) && set({ at, edge: null, ...(at ? { chapter: chapterOf(at) } : {}) }),
  /** 翻到另一章 */
  turnTo: (chapter: string, edge: 'start' | 'end') => set({ ...QUIET, at: null, open: null, anchor: null, highlight: null, noting: 0, chapter, edge }),
  move: () => get().moved || set({ moved: true }),
  end: (ended: boolean) => get().ended !== ended && set({ ended }),
  /** 用户自己翻了页，不再跟着刚才点的词 */
  leave: () => get().anchor && set({ anchor: null, highlight: null }),
  open: (id: string, word: number | null = null, source: 'tap' | 'playback' = 'tap') => set((s) => ({ ...QUIET, at: id, chapter: chapterOf(id), edge: null, highlight: null, open: { id, word }, openTurn: s.openTurn + (source === 'tap' ? 1 : 0), anchor: { id, word }, noting: s.open?.id === id ? s.noting : 0 })),
  /** 在解释里点了一个词：原句里也标出它。还是这一句，不算又点开一次 */
  pick: (word: number | null, phrase?: number) => set((s) => (s.open ? { open: { id: s.open.id, word, ...(phrase === undefined ? {} : { phrase }) } } : s)),
  /** 去书里的另一处，只是过去，不点开 */
  goTo: (id: string, highlight = false) => set({ ...QUIET, at: id, chapter: chapterOf(id), edge: null, open: null, anchor: { id, word: null }, highlight: highlight ? id : null, noting: 0 }),
  close: () => set({ ...QUIET, open: null, noting: 0 }),
  /** 收起所有小面板 */
  actions: (actions: ReaderState['actions']) => set({ ...QUIET, actions }),
  quiet: () => (get().pop || get().selection || get().actions) && set(QUIET),
  show: (pop: Pop) => set({ ...QUIET, pop }),
  toggle: (pop: Pop) => set((s) => ({ ...QUIET, pop: s.pop === pop ? null : pop })),
  select: (selection: Selection) => set({ ...QUIET, selection }),
  note: () => set((s) => ({ noting: s.noting + 1 })),
  correct: (correcting: boolean, correctAt: number | null = null) => set({ ...QUIET, correcting, correctAt }),
  lookUp: (lookingUp: boolean) => set((s) => ({ ...QUIET, pop: s.pop === 'find' ? 'find' : null, lookingUp })),
  menu: (menu: ReaderState['menu']) => set({ menu, actions: null }),
}
