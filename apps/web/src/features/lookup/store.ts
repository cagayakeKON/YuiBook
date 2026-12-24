import type { LookupResult, ResultRef } from '@yuibook/shared'
import { create } from 'zustand'
import { findLocal, getData, loadChapters, rememberLookup, resolveResult, run, unread } from '../../data/index.ts'
import { askPicture, askText, type Picked, pictureKey, storedAnswer, textKey } from '../../engine/explain/index.ts'
import { codeOf } from '../../engine/send.ts'
import { attempt, handleFailure } from '../../errors.ts'
import { shrinkImage } from '../../platform/index.ts'
import { loadExamples } from './examples.ts'

interface Snapshot {
  ref: ResultRef
  scroll: number
}
export interface LookupState {
  status: 'home' | 'waiting' | 'result' | 'error'
  query: string
  /** 放进来的图片，缩小后的样子 */
  image: string | null
  /** 从书里选的字在哪一句 */
  at: Picked | null
  /** 正在问的那一条。写出来的内容从 answering 里看 */
  key: string | null
  ref: ResultRef | null
  /** 点开的是第几个词 */
  part: number | null
  /** 没有查到是为什么 */
  error: string | null
  /** 一层层点进去，返回时一层层退出来 */
  pile: Snapshot[]
  /** 从哪个画面来的，退到头时回到那里 */
  from: string | null
  /** 换一次内容加一。查好了接着显示，不算换 */
  turn: number
}
const HOME: LookupState = { status: 'home', query: '', image: null, at: null, key: null, ref: null, part: null, error: null, pile: [], from: null, turn: 0 }
export const useLookup = create<LookupState>(() => HOME)
const { getState: get, setState: set } = useLookup

/** 送去看的图片最长的一边 */
const IMAGE_SIZE = 1568
let job = 0
let pendingRef: { ref: ResultRef; job: number } | null = null
/** 显示结果的那一块，返回时要回到原来的位置。同一时间只有一块 */
export const lookupScroll: { current: HTMLElement | null } = { current: null }
const scroller = () => lookupScroll.current
/** 换了内容，从头看起 */
const show = (next: Partial<LookupState>) => {
  set({ ...HOME, ...next, turn: get().turn + 1 })
  scroller()?.scrollTo({ top: 0 })
}
const push = (): Snapshot[] => {
  const { status, ref, pile } = get()
  return status === 'result' && ref ? [...pile, { ref, scroll: scroller()?.scrollTop ?? 0 }] : pile
}
const remember = (ref: ResultRef) => {
  const found = resolveResult(getData(), ref)
  if (found?.query) run(rememberLookup({ lang: found.lang, query: found.query, meaning: found.meaning.slice(0, 40), ref: found.ref }))
}
interface Asking {
  image?: string | null
  at?: Picked | null
  /** 存着的不要，重新问 */
  fresh?: boolean
}

export const lookup = {
  home(keepQuery = '') {
    job++
    show({ query: keepQuery })
  },
  /** 打开一个结果。书里已经没有它了就返回 false */
  open(ref: ResultRef, { fresh = false, from }: { fresh?: boolean; from?: string } = {}): boolean {
    const mine = ++job
    const found = resolveResult(getData(), ref)
    if (!found) {
      // 那一章还没有读进来，读好以后再打开
      const far = unread(getData(), ref)
      if (far) {
        const failed = (error?: unknown) => {
          if (mine !== job) return
          handleFailure(error, { area: 'lookup', level: 'error', code: 'lookup.failed', visible: true })
          pendingRef = { ref, job: mine }
          show({ status: 'error', error: 'content.missing', pile: push(), from: from ?? get().from })
        }
        void loadChapters(far.bookId, [far.chapter]).then(() => {
          if (mine !== job) return
          if (unread(getData(), ref) || !resolveResult(getData(), ref)) return failed()
          lookup.open(ref, { fresh, ...(from === undefined ? {} : { from }) })
        }, failed)
      }
      return far !== null
    }
    const before = get()
    show({ status: 'result', ref: found.ref, pile: fresh ? [] : push(), from: fresh ? (from ?? null) : before.from })
    remember(found.ref)
    return true
  },
  /** 在收藏的详情栏里看一条，不记进“查过的” */
  show(ref: ResultRef) {
    job++
    show({ status: 'result', ref })
  },
  async ask(text: string, { image = null, at = null, fresh = false }: Asking = {}) {
    const query = text.trim()
    if (!query && !image) return
    const mine = ++job
    if (!image && !fresh) {
      const local = findLocal(getData(), query)
      if (local && lookup.open(local)) return
      const example = at ? undefined : (await loadExamples()).find((e) => e.query === query)
      if (mine !== job) return
      const known = await attempt(() => example ?? storedAnswer(query, at), { area: 'lookup', code: 'storage.answer', level: 'error', visible: true })
      if (mine !== job) return
      if (!known.ok) {
        show({ status: 'error', query, at, error: 'storage.answer', pile: push(), from: get().from })
        return
      }
      if (known.value) return void lookup.open({ type: 'free', result: known.value })
    }
    show({ status: 'waiting', query, image, at, key: image ? pictureKey(image) : textKey(query, at), pile: push(), from: get().from })
    const asked = await attempt(
      () => (image ? askPicture(image, fresh) : askText(query, at, fresh)),
      (error) => ({ area: 'lookup', level: 'error', code: codeOf(error), visible: true }),
    )
    if (mine !== job) return
    if (asked.ok) lookup.finish(asked.value.result)
    else set({ status: 'error', error: codeOf(asked.error) })
  },
  /** 查好了：就在原来的地方换成完整的 */
  finish(result: LookupResult) {
    const ref: ResultRef = { type: 'free', result }
    set({ status: 'result', ref, error: null })
    remember(ref)
  },
  /** 看一张图片。打不开就返回 false */
  async askImage(file: Blob): Promise<boolean> {
    const result = await attempt(() => shrinkImage(file, IMAGE_SIZE), { area: 'lookup', code: 'lookup.picture', level: 'error', visible: true })
    if (result.ok) void lookup.ask('', { image: result.value })
    return result.ok
  },
  retry() {
    if (pendingRef?.job === job) return void lookup.open(pendingRef.ref)
    const { query, image, at } = get()
    void lookup.ask(query, { image, at })
  },
  /** 内容改过、收藏过以后，换成新的那一条，不多记一层 */
  replace: (ref: ResultRef) => {
    job++
    set({ status: 'result', ref, error: null })
  },
  /** 正在看的还是这一条，就换成另一份 */
  swap: (from: ResultRef, to: ResultRef) => {
    if (get().ref !== from) return
    set({ ref: to })
    remember(to)
  },
  togglePart: (n: number) => set((s) => ({ part: s.part === n ? null : n })),
  /** 退一层。退到头了返回 false */
  back(): boolean {
    job++
    const { pile, error, query, from, turn } = get()
    const last = pile.at(-1)
    if (last) {
      set({ ...HOME, status: 'result', ref: last.ref, pile: pile.slice(0, -1), from, turn: turn + 1 })
      requestAnimationFrame(() => scroller()?.scrollTo({ top: last.scroll }))
      return true
    }
    if (from) return false
    show({ query: error ? query : '' })
    return true
  },
}
