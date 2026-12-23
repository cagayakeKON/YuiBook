import type { LookupResult, ResultRef } from '@yuibook/shared'
import { create } from 'zustand'
import { findLocal, getData, loadChapters, rememberLookup, resolveResult, run, unread } from '../../data/index.ts'
import { askAbout, type ExplainError, explain } from '../../engine/explain.ts'
import { shrinkImage } from '../../platform/index.ts'
import { loadExamples } from './examples.ts'

export interface Asked {
  id: number
  question: string
  /** null 是还在想 */
  answer: string | null
  error?: ExplainError
  saved?: boolean
}
interface Snapshot {
  ref: ResultRef
  asked: Asked[]
  scroll: number
}
export interface LookupState {
  status: 'home' | 'waiting' | 'result' | 'error'
  query: string
  /** 放进来的图片：缩小后的样子，和原来的文件（再查一次时用） */
  image: string | null
  file: Blob | null
  ref: ResultRef | null
  asked: Asked[]
  /** 点开的是第几个词 */
  part: number | null
  error: ExplainError | null
  /** 一层层点进去，返回时一层层退出来 */
  pile: Snapshot[]
  /** 从哪个画面来的，退到头时回到那里 */
  from: string | null
}
const HOME: LookupState = { status: 'home', query: '', image: null, file: null, ref: null, asked: [], part: null, error: null, pile: [], from: null }
export const useLookup = create<LookupState>(() => HOME)
const { getState: get, setState: set } = useLookup

/** 送去看的图片最长的一边 */
const IMAGE_SIZE = 1568
let job = 0
/** 显示结果的那一块，返回时要回到原来的位置。同一时间只有一块 */
export const lookupScroll: { current: HTMLElement | null } = { current: null }
const scroller = () => lookupScroll.current
/** 换了内容，从头看起 */
const show = (next: Partial<LookupState>) => {
  set({ ...HOME, ...next })
  scroller()?.scrollTo({ top: 0 })
}
const push = (): Snapshot[] => {
  const { status, ref, asked, pile } = get()
  return status === 'result' && ref ? [...pile, { ref, asked, scroll: scroller()?.scrollTop ?? 0 }] : pile
}

export const lookup = {
  home(keepQuery = '') {
    job++
    show({ query: keepQuery })
  },
  /** 打开一个结果。书里已经没有它了就返回 false */
  open(ref: ResultRef, { fresh = false, from }: { fresh?: boolean; from?: string } = {}): boolean {
    const found = resolveResult(getData(), ref)
    if (!found) {
      // 那一章还没有读进来，读好以后再打开
      const far = unread(getData(), ref)
      if (far) void loadChapters(far.bookId, [far.chapter]).then(() => unread(getData(), ref) || lookup.open(ref, { fresh, ...(from === undefined ? {} : { from }) }))
      return far !== null
    }
    job++
    const before = get()
    show({ status: 'result', ref: found.ref, pile: fresh ? [] : push(), from: fresh ? (from ?? null) : before.from })
    if (!found.image) run(rememberLookup({ lang: found.lang, query: found.query, meaning: found.meaning.slice(0, 40), ref: found.ref }))
    return true
  },
  /** 在收藏的详情栏里看一条，不记进“查过的” */
  show(ref: ResultRef) {
    job++
    show({ status: 'result', ref })
  },
  async ask(text: string, image: Blob | null = null, preview: string | null = null) {
    const query = text.trim()
    if (!query && !image) return
    const mine = ++job
    if (!image) {
      const local = findLocal(getData(), query)
      if (local && lookup.open(local)) return
      const example = (await loadExamples().catch(() => [])).find((e) => e.query === query)
      if (mine !== job) return
      if (example) return void lookup.open({ type: 'free', result: example })
    }
    show({ status: 'waiting', query, image: preview, file: image, pile: push(), from: get().from })
    const answer = await explain({ text: query, image, preview })
    if (mine !== job) return
    if ('error' in answer) return set({ status: 'error', error: answer.error })
    set({ status: 'home' })
    lookup.open({ type: 'free', result: answer.result })
  },
  /** 看一张图片。打不开就返回 false */
  async askImage(file: Blob): Promise<boolean> {
    try {
      const preview = await shrinkImage(file, IMAGE_SIZE)
      void lookup.ask('', file, preview)
      return true
    } catch {
      return false
    }
  },
  retry() {
    const { query, file, image } = get()
    void lookup.ask(query, file, image)
  },
  /** 内容改过、收藏过以后，换成新的那一条，不多记一层 */
  replace: (ref: ResultRef) => set({ status: 'result', ref, error: null }),
  async follow(question: string, about: Pick<LookupResult, 'followUps' | 'query' | 'meaning' | 'lang'>) {
    const q = question.trim()
    if (!q) return
    const { ref } = get()
    const known = about.followUps.find((f) => f.question === q)?.answer
    set((s) => ({ asked: [...s.asked, { id: s.asked.length, question: q, answer: known || null }] }))
    if (known) return
    const answer = await askAbout(about, q)
    if (get().ref !== ref) return
    set((s) => ({ asked: s.asked.map((a) => (a.question === q && a.answer === null ? { ...a, answer: 'error' in answer ? '' : answer.text, ...('error' in answer ? { error: answer.error } : {}) } : a)) }))
  },
  markSaved: (n: number, saved: boolean) => set((s) => ({ asked: s.asked.map((a, i) => (i === n ? { ...a, saved } : a)) })),
  togglePart: (n: number) => set((s) => ({ part: s.part === n ? null : n })),
  /** 退一层。退到头了返回 false */
  back(): boolean {
    job++
    const { pile, error, query, from } = get()
    const last = pile.at(-1)
    if (last) {
      set({ ...HOME, status: 'result', ref: last.ref, asked: last.asked, pile: pile.slice(0, -1), from })
      requestAnimationFrame(() => scroller()?.scrollTo({ top: last.scroll }))
      return true
    }
    if (from) return false
    show({ query: error ? query : '' })
    return true
  },
}
