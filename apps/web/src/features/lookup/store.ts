import type { LookupRecord, LookupResult, ResultRef } from '@yuibook/shared'
import { create } from 'zustand'
import { dataStore, findLocal, getData, loadChapters, nativeLang, nativeOf, rememberLookup, resolveResult, run, unread } from '../../data/index.ts'
import { askPicture, askText, type Picked, pictureKey, storedAnswer, textKey } from '../../engine/explain/index.ts'
import { codeOf } from '../../engine/send.ts'
import { attempt, handleFailure } from '../../errors.ts'
import { paths } from '../../navigation.ts'
import { shrinkImage } from '../../platform/index.ts'
import { loadExamples } from './examples.ts'

interface Snapshot {
  ref: ResultRef
  scroll: number
  from: string | null
  asked: boolean
}
interface OpenOptions {
  direct?: boolean
  from?: string
  /** 是人自己要查才打开的，不是顺着翻过来的 */
  asked?: boolean
  history?: LookupRecord
}
export interface LookupState {
  status: 'home' | 'waiting' | 'result' | 'error'
  query: string
  /** 这次查询的解释语言。发出后不受设置同步、换书的影响 */
  native: string | null
  /** 阅读面板里的手动输入只借用书的解释语言，不把正文发出去 */
  bookId: string | null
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
  /** 是从别处直接点进来的，不是在查询里打字查的。退到头就回到那里，不去查询的首页 */
  direct: boolean
  /** 独立详情页所属的栏目。阅读面板直达时没有栏目。 */
  from: string | null
  /** 在翻看收藏：只看存着的，不自己去问 AI。一层层点进去也一样 */
  browsing: boolean
  /** 翻看收藏时，这一条是人自己要查才打开的，那就去查 */
  asked: boolean
  /** 换一次内容加一。查好了接着显示，不算换 */
  turn: number
}
const HOME: LookupState = { status: 'home', query: '', native: null, bookId: null, image: null, at: null, key: null, ref: null, part: null, error: null, pile: [], direct: false, from: null, browsing: false, asked: false, turn: 0 }
export const useLookup = create<LookupState>(() => HOME)
const { getState: get, setState: set } = useLookup

/** 送去看的图片最长的一边 */
const IMAGE_SIZE = 1568
let job = 0
/** 详情从旁栏换到整屏、再换回来时，原来滚到哪里 */
let carried: number | null = null
let pendingRef: { ref: ResultRef; options: OpenOptions; job: number } | null = null
/** 显示结果的那一块，返回时要回到原来的位置。同一时间只有一块 */
export const lookupScroll: { current: HTMLElement | null } = { current: null }
const scroller = () => lookupScroll.current
/** 换了内容，从头看起 */
const show = (next: Partial<LookupState>) => {
  set({ ...HOME, ...next, turn: get().turn + 1 })
  scroller()?.scrollTo({ top: 0 })
}
const push = (): Snapshot[] => {
  const { status, ref, pile, from, asked } = get()
  return status === 'result' && ref ? [...pile, { ref, from, asked, scroll: scroller()?.scrollTop ?? 0 }] : pile
}
const remember = (ref: ResultRef) => {
  const found = resolveResult(getData(), ref)
  if (found?.query) run(rememberLookup({ lang: found.lang, explainLang: nativeOf(found), query: found.query, meaning: found.meaning.slice(0, 40), ref: found.ref, ...(found.ref.type !== 'free' && { snapshot: found }) }))
}
interface Asking {
  image?: string | null
  at?: Picked | null
  bookId?: string | null
  native?: string | null
  /** 存着的不要，重新问 */
  fresh?: boolean
}
const languageFor = (id?: string | null) => (id ? getData().library.book(id)?.record.explainLang : null) ?? nativeLang()

export const lookup = {
  home(keepQuery = '') {
    job++
    show({ query: keepQuery })
  },
  /** 从别处拿一段字来查，先清干净 */
  enter() {
    job++
    show({ direct: true })
  },
  /** 自己打开查询。上次是从别处直接点进来的、在翻收藏的，就从首页开始，不然接着看上次的 */
  visit() {
    if (get().direct || get().browsing) lookup.home()
  },
  /** 打开一个结果。direct 是从别处直接点进来的。书里已经没有它了就返回 false */
  open(ref: ResultRef, options: OpenOptions = {}): boolean {
    const { direct = false, asked = false, history } = options
    const origin = { direct: direct || get().direct, from: direct ? (options.from ?? null) : get().from, browsing: direct ? options.from === paths.favorites : get().browsing, asked }
    const mine = ++job
    const found = resolveResult(getData(), ref)
    if (!found) {
      // 那一章还没有读进来，读好以后再打开
      const far = unread(getData(), ref)
      if (far) {
        const failed = (error?: unknown) => {
          if (mine !== job) return
          handleFailure(error, { area: 'lookup', level: 'error', code: 'lookup.failed', visible: true })
          pendingRef = { ref, options, job: mine }
          show({ status: 'error', error: 'content.missing', pile: direct ? [] : push(), ...origin })
        }
        void loadChapters(far.bookId, [far.chapter]).then(() => {
          if (mine !== job) return
          if (unread(getData(), ref) || !resolveResult(getData(), ref)) return failed()
          lookup.open(ref, options)
        }, failed)
      }
      return far !== null
    }
    show({ status: 'result', ref: found.ref, pile: direct ? [] : push(), ...origin })
    // 换了语言时重看的是快照。保留原位置，切回来仍可回到原书。
    if (history && found.ref.type === 'free' && found.ref.saved) run(rememberLookup(history))
    else remember(found.ref)
    return true
  },
  /** 在收藏的详情栏里看一条，不记进“查过的” */
  show(ref: ResultRef) {
    job++
    show({ status: 'result', ref, browsing: true })
  },
  /** 同一个详情换个地方显示：转过屏幕时，旁栏和整屏互相换。内容、看到第几层都不变，也不重新查 */
  handOver(from: string | null) {
    carried = scroller()?.scrollTop ?? null
    set({ direct: from !== null, from })
  },
  /** 换过来以后，滚到原来的位置 */
  arrive() {
    if (carried !== null) scroller()?.scrollTo({ top: carried })
    carried = null
  },
  async ask(text: string, { image = null, at = null, fresh = false, bookId = at?.bookId ?? null, native: requested }: Asking = {}) {
    const query = text.trim()
    if (!query && !image) return
    const mine = ++job
    const native = requested ?? languageFor(bookId)
    const request = { query, image, native, bookId, at, pile: push(), direct: get().direct, from: get().from === paths.favorites ? null : get().from }
    if (!image && !fresh) {
      const book = bookId ? getData().library.book(bookId) : undefined
      if (book?.explanationState && book.record.explainLang === native) {
        if (book.explanationState === 'loading') await dataStore.retryExplanations(book.id)
        if (mine !== job) return
        if (getData().library.book(book.id)?.explanationState) return show({ ...request, status: 'error', error: 'storage.answer' })
      }
      const local = findLocal(getData(), query, native, at)
      if (local && lookup.open(local)) {
        set({ from: request.from, browsing: false })
        return
      }
      const known = await attempt(
        async () => {
          const cached = await storedAnswer(query, at, native)
          if (cached || at || mine !== job) return cached
          return (await loadExamples(native, true)).find((e) => e.query === query)
        },
        { area: 'lookup', code: 'storage.answer', level: 'error', visible: true },
      )
      if (mine !== job) return
      if (!known.ok) {
        show({ ...request, status: 'error', error: 'storage.answer' })
        return
      }
      if (known.value) {
        lookup.open({ type: 'free', result: { ...known.value, explainLang: native } })
        set({ from: request.from, browsing: false })
        return
      }
    }
    show({ ...request, status: 'waiting', key: image ? pictureKey(image, native) : textKey(query, at, native) })
    const asked = await attempt(
      () => (image ? askPicture(image, fresh, native) : askText(query, at, fresh, native)),
      (error) => ({ area: 'lookup', level: 'error', code: codeOf(error), visible: true }),
    )
    if (mine !== job) return
    if (asked.ok) lookup.finish({ ...asked.value.result, explainLang: native })
    else set({ status: 'error', error: codeOf(asked.error) })
  },
  /** 查好了：就在原来的地方换成完整的 */
  finish(result: LookupResult) {
    const ref: ResultRef = { type: 'free', result }
    set({ status: 'result', ref, error: null })
    remember(ref)
  },
  /** 看一张图片。打不开就返回 false */
  async askImage(file: Blob, bookId: string | null = null): Promise<boolean> {
    const native = languageFor(bookId)
    const mine = ++job
    const result = await attempt(() => shrinkImage(file, IMAGE_SIZE), { area: 'lookup', code: 'lookup.picture', level: 'error', visible: true })
    if (result.ok && mine === job) void lookup.ask('', { image: result.value, native, bookId })
    return result.ok
  },
  async retry() {
    if (pendingRef?.job === job) return void lookup.open(pendingRef.ref, pendingRef.options)
    const { query, image, at, native, bookId } = get()
    const mine = job
    if (bookId && getData().library.book(bookId)?.explanationState === 'failed') await dataStore.retryExplanations(bookId)
    if (mine === job) await lookup.ask(query, { image, at, native, bookId })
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
    const { pile, error, query, direct, browsing, turn } = get()
    const last = pile.at(-1)
    if (last) {
      set({ ...HOME, status: 'result', ref: last.ref, pile: pile.slice(0, -1), direct, from: last.from, browsing, asked: last.asked, turn: turn + 1 })
      requestAnimationFrame(() => scroller()?.scrollTo({ top: last.scroll }))
      return true
    }
    if (direct) return false
    show({ query: error ? query : '' })
    return true
  },
}
