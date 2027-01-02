import { chapterOf } from '@yuibook/shared'
import { create } from 'zustand'
import { dataStore, type PicturePlace } from '../../data/index.ts'
import type { Box } from './placing.ts'
import { type Cuts, movedIn } from './recut.ts'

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
/** 解析开着的那一句。选中的是词组时，phrase 是它从第几个字开始；选中句子结构、语法里提到的一段时，span 是它在原句的位置 */
export interface Opened extends Spot {
  phrase?: number
  span?: [number, number]
}
/** 解释里的四样。手机上一次看一样，电脑上从上到下排着 */
export type Part = 'words' | 'structure' | 'grammar' | 'note'
export interface Selection {
  /** 轻点用应用高亮，不建立系统选区。 */
  tapped?: boolean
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
export type Pop = 'settings' | 'audioSettings' | 'sound' | 'find' | 'contents' | 'bookmarks'
export interface ReaderState {
  /** 当前阅读会话属于哪本书与递增会话号，防止快速换书时旧卸载补写跨书串写 */
  bookId: string | null
  session: number
  /** 请求定位的递增序号：过期跳转或测量结果不能覆盖更新的目标 */
  requestSeq: number
  /** 当前目标是否已实际呈现在画面上。目标未显示就退出时保留此前有效进度 */
  confirmed: boolean
  /** 停在哪一句。null 是还在扉页 */
  at: string | null
  /** 显示的是哪一章。null 是正文的第一章 */
  chapter: string | null
  /** 眼前只有图、没有句子时，是正文的哪一块。at 还是图旁边的那一句 */
  picture: string | null
  /** 刚翻到这一章：停在开头还是结尾。停好以后就清掉 */
  edge: 'start' | 'end' | null
  /** 解析开着的是哪一句，标出其中哪个词 */
  actions: (Spot & Pick<Selection, 'rects' | 'at'>) | null
  open: Opened | null
  /** 用户要看一句的解释时加一：点同一句、关掉再开、上一句下一句都算。解释跟着它从头写起。连续朗读自己走到下一句不算 */
  openTurn: number
  /** 当前打开是否已展开到完整详解。跟读保留，重新点句复位。 */
  expanded: boolean
  fromBrief: boolean
  /** 手机上在看哪一样。查完一个词回来、转屏幕都不变，点开一句才回到词语 */
  part: Part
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
const START: ReaderState = {
  bookId: null,
  session: 0,
  requestSeq: 0,
  confirmed: false,
  at: null,
  chapter: null,
  picture: null,
  edge: null,
  actions: null,
  open: null,
  openTurn: 0,
  expanded: false,
  fromBrief: false,
  part: 'words',
  moved: false,
  ended: false,
  anchor: null,
  highlight: null,
  pop: null,
  selection: null,
  noting: 0,
  correcting: false,
  correctAt: null,
  lookingUp: false,
  menu: null,
}
export const useReader = create<ReaderState>(() => START)
const { setState: set, getState: get } = useReader

/** 正文定位要守住的词：优先用已选中的词，否则用轻点打开时记下的锚点词（不改变解释面板是否选中） */
export const anchorWord = (s: Pick<ReaderState, 'open' | 'anchor'>): number | null => {
  if (!s.open) return null
  if (s.open.word !== null) return s.open.word
  return s.anchor?.id === s.open.id ? s.anchor.word : null
}

/**
 * 轻点的是一个词，字也跟着换。选中的一段字不变，换成碰到的那几个词。
 * 句子按编号找：前面的句子可能刚被别的设备合并、拆开。那一句没有了，就不再选中。
 */
function reselect(selection: Selection, old: Cuts, now: Cuts, moved: ReturnType<typeof movedIn>): Selection | null {
  let text = selection.text
  const words = selection.words.flatMap(({ sentence, n }) => {
    const before = old[sentence]
    const index = before ? now.findIndex((s) => s?.id === before.id) : -1
    const after = now[index]
    if (!before || !after) return before && now[sentence] ? [] : [{ sentence, n }]
    const [from, to] = before.words[n]?.at ?? []
    if (before.words === after.words || before.text !== after.text || from === undefined || to === undefined) return [{ sentence: index, n }]
    if (!selection.tapped) return after.words.flatMap((w, i) => (w.at[0] < to && w.at[1] > from ? [{ sentence: index, n: i }] : []))
    const at = moved(before.id, n)
    const word = at === null ? undefined : after.words[at]
    if (at === null || !word) return []
    text = after.text.slice(...word.at)
    return [{ sentence: index, n: at }]
  })
  if (!words.length && selection.words.length) return null
  const list = words.filter((w, i) => words.findIndex((x) => x.sentence === w.sentence && x.n === w.n) === i)
  return text === selection.text && JSON.stringify(list) === JSON.stringify(selection.words) ? selection : { ...selection, words: list, text }
}

const QUIET = { pop: null, selection: null, actions: null } as const
export const reader = {
  /** 打开一本书。picture 是上次停在哪张图：先回到图那里，at 是图旁边的那一句，图在另一章时没有 */
  enter: (at: string | null, bookId: string | null = null, picture: PicturePlace | null = null) =>
    set((s) => ({
      ...START,
      bookId,
      session: s.session + 1,
      requestSeq: s.requestSeq + 1,
      confirmed: false,
      ...(picture ? { at: at && chapterOf(at) === picture.chapter ? at : null, chapter: picture.chapter, picture: picture.block } : { at, chapter: at && chapterOf(at), anchor: at ? { id: at, word: null } : null }),
    })),
  /** 确认当前会话的阅读画面已实际呈现，允许按原规则延迟保存进度 */
  confirm: (bookId: string, session: number) => {
    const s = get()
    if (s.bookId === bookId && s.session === session && !s.confirmed) set({ confirmed: true })
  },
  /** 读到这里了。眼前只有图时，picture 是哪一张 */
  place: (at: string | null, picture: string | null = null) => (get().at !== at || get().picture !== picture || get().edge || !get().confirmed) && set({ at, picture, edge: null, confirmed: true, ...(at ? { chapter: chapterOf(at) } : {}) }),
  /** 翻到另一章 */
  turnTo: (chapter: string, edge: 'start' | 'end') => set((s) => ({ ...QUIET, requestSeq: s.requestSeq + 1, confirmed: false, at: null, picture: null, open: null, anchor: null, highlight: null, noting: 0, chapter, edge })),
  move: () => get().moved || set({ moved: true }),
  end: (ended: boolean) => get().ended !== ended && set({ ended }),
  /** 用户自己翻了页，不再跟着刚才点的词 */
  leave: () => get().anchor && set({ anchor: null, highlight: null }),
  /**
   * 看一句的解释，从译文和第一个词看起。
   * near 是手指点在哪个词上：只用来让正文停在那里，不选中它，解释也不滚过去。word 是从查询、搜索来的，原句里标出它。
   */
  open: (id: string, { near = null, word = null, confirmed = true, expanded = word !== null }: { near?: number | null; word?: number | null; confirmed?: boolean; expanded?: boolean } = {}) =>
    set((s) => ({ ...QUIET, requestSeq: s.requestSeq + 1, confirmed: confirmed ? true : s.confirmed, at: id, chapter: chapterOf(id), picture: null, edge: null, highlight: null, open: { id, word }, openTurn: s.openTurn + 1, expanded, fromBrief: false, part: 'words', anchor: { id, word: word ?? near }, noting: 0 })),
  /** 连续朗读走到了下一句，解释跟着换。不是用户要看的，手机上还停在刚才那一样 */
  follow: (id: string) => set({ ...QUIET, confirmed: true, at: id, chapter: chapterOf(id), picture: null, edge: null, highlight: null, open: { id, word: null }, anchor: { id, word: null }, noting: 0 }),
  /** 在解释里点了一个词：原句里也标出它。还是这一句，不算又点开一次 */
  pick: (word: number | null, phrase?: number) => set((s) => (s.open ? { open: { id: s.open.id, word, ...(phrase === undefined ? {} : { phrase }) }, part: 'words' } : s)),
  /** 在句子结构、语法里点了一段：原句里标出这几个字。null 是放开 */
  locate: (span: [number, number] | null, part: Part) => set((s) => (s.open ? { open: { id: s.open.id, word: null, ...(span && { span }) }, part } : s)),
  expand: (expanded: boolean) => set({ expanded, fromBrief: expanded }),
  turn: (part: Part) => set({ part }),
  /** 去书里的另一处，只是过去，不点开。未确认展示前不覆盖已保存进度 */
  goTo: (id: string, highlight = false) => set((s) => ({ ...QUIET, requestSeq: s.requestSeq + 1, confirmed: false, at: id, chapter: chapterOf(id), picture: null, edge: null, open: null, anchor: { id, word: null }, highlight: highlight ? id : null, noting: 0 })),
  close: () => set({ ...QUIET, open: null, noting: 0 }),
  /** 收起所有小面板 */
  actions: (actions: ReaderState['actions']) => set({ ...QUIET, actions }),
  quiet: () => (get().pop || get().selection || get().actions) && set(QUIET),
  show: (pop: Pop) => set({ ...QUIET, pop }),
  toggle: (pop: Pop) => set((s) => ({ ...QUIET, pop: s.pop === pop ? null : pop })),
  select: (selection: Selection) => set({ ...QUIET, selection }),
  /** 一句里的词重新切过了。记着的都是第几个词，换成现在的第几个 */
  recut: (old: Cuts, now: Cuts) =>
    set((s) => {
      const moved = movedIn(old, now)
      const spot = <T extends Spot>(it: T | null): T | null => {
        const word = it && it.word !== null ? moved(it.id, it.word) : null
        return it && word !== it.word ? { ...it, word } : it
      }
      const [open, anchor, actions] = [spot(s.open), spot(s.anchor), spot(s.actions)]
      const selection = s.selection && reselect(s.selection, old, now, moved)
      return open === s.open && anchor === s.anchor && actions === s.actions && selection === s.selection ? s : { open, anchor, actions, selection }
    }),
  note: () => set((s) => ({ noting: s.noting + 1, expanded: true, part: 'note' })),
  /** 笔记写完了 */
  noted: () => get().noting > 0 && set({ noting: 0 }),
  correct: (correcting: boolean, correctAt: number | null = null) => set({ ...QUIET, correcting, correctAt }),
  lookUp: (lookingUp: boolean) => set((s) => ({ ...QUIET, pop: s.pop === 'find' ? 'find' : null, lookingUp })),
  menu: (menu: ReaderState['menu']) => set({ menu, actions: null }),
}

/**
 * 解释回来、词重新切过以后，点中的还是原来那个地方。
 * 数据一变就换，赶在重画以前：画的时候还是旧的第几个，就会闪一下别的词，翻页也会退回这一句开头那一页。
 */
export const watchRecut = (bookId: string): (() => void) =>
  dataStore.subscribe(({ library }, { library: old }) => {
    if (library === old) return
    const [before, now] = [old.book(bookId), library.book(bookId)]
    if (before && now && before !== now) reader.recut(before.sentences, now.sentences)
  })
