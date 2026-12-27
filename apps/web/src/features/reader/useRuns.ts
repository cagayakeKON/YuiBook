import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Chapter, type ChapterBlock, lastPageOf, SPACE } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { useMoving } from '../../navigation.ts'
import { hasMouse } from '../../platform/index.ts'
import { fontsReady, loadFontsForRange, loadImagesForRange } from './assets.ts'
import { lacking, learnHeights, newTall, refitted, rescaled, resting, rolling, runAtY, runsBetween, type Tall } from './buffer.ts'
import { firstRect, lastRect } from './dom.ts'
import { agreement, fitBefore, forget, type Local, newLocal, pageOfColumn, roughRows, setEnd, showing } from './local.ts'
import { discard, recall, record } from './measured.ts'
import { batchFor, lastTouch, learned, PATIENCE, restFor, starved, watchTouch } from './pace.ts'
import { contentHash, covers, grown, lookOf, MEASURE_BATCH, mergePinned, type Range, type Run, rangeAround, rangeOn, runWith, type Start, scrollLookOf, splitRuns, textWidth, WINDOW_THRESHOLD, windowForPage } from './runs.ts'
import { useReader } from './store.ts'
import { trace } from './trace.ts'

/** 整章都排好以后，每一份在哪里、一共几页 */
interface Placed {
  starts: Start[]
  pages: number
}
/** 这次打开应用以后排过的。回到看过的一章、关上解析再打开这本书，都不用从头排 */
const placed = new Map<string, Placed>()
const PLACED = 24
function keepPlaced(key: string, value: Placed) {
  placed.delete(key)
  placed.set(key, value)
  for (const old of placed.keys()) if (placed.size > PLACED) placed.delete(old)
}
/** 仅供单测清理模块内排版缓存 */
export function clearPlacedCache(): void {
  placed.clear()
}

/** 一章拆成哪几份、内容的指纹。正文没有换过就不用再算：回到看过的一章、关上再打开同一本书都用得上 */
const splits = new WeakMap<readonly ChapterBlock[], Run[]>()
const prints = new WeakMap<readonly ChapterBlock[], string>()
const printOf = (blocks: readonly ChapterBlock[]): string => {
  const known = prints.get(blocks) ?? contentHash(blocks)
  prints.set(blocks, known)
  return known
}

/** 图和字体备不齐，最多等这么久 */
const ASSETS = 1500
/** 从中间打开时，眼前几份的字体最多等这么久。再久就先用别的字体画出来，取到以后再对一次位置 */
const NEARBY = 500
/** 换过几次排版以后，再换回来还能停在原来的那一页。只留最近几种 */
const LOCALS = 4
/** 图和字体到了以后，过这么久再看一遍可见块位置 */
const SETTLE = 200
/** 要去的地方就在后面几份里，就马上画；再远的分批测算 */
const CLOSE = 3
/** 停下来不滚这么久，才往上面补：补的时候要对一次位置，会打断手指甩出去的滚动。电脑上也从这时起才收走远处的 */
const STILL = 160
/** 电脑上点过、按过键以后，这么久没有再动才整理前后的正文：先让解析那一栏画出来 */
const CLICKED = 300
/** 离画好的最上面只剩这么远了，不等停下也要补 */
const NEAR = 700
/** 翻页过渡（320ms）结束后再回收远端正文，避免动画中途卸载元素 */
const RECYCLE_DELAY = 380
/** 翻页缓存复用校验容差（CSS 像素） */
const VERIFY_EPS = 1.5

/** 最近量一份要多久（毫秒）。换一本书也接着用，机器还是同一台 */
let each = 0

/** 等到不忙的时候再做。iPad 上没有 requestIdleCallback，就等画完这一帧 */
function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(work, { timeout: 120 })
    return () => cancelIdleCallback(id)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(work, 0)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/** 这一份停在哪里 */
function endOf(article: Element, run: Element, pitch: number): Start | undefined {
  const end = lastRect(run.lastElementChild)
  const box = article.getBoundingClientRect()
  return end && { column: Math.floor((end.left - box.left + 4) / pitch), top: Math.round((end.bottom - box.top) * 100) / 100 }
}

/** 一份正文，或者离屏测算用的一份 */
interface Piece {
  n: number
  el: HTMLElement
  measuring: boolean
}
function piecesIn(article: Element, total: number): Piece[] {
  const out: Piece[] = []
  for (const el of article.querySelectorAll<HTMLElement>(':scope > [data-run], :scope > [data-measure-run]')) {
    const measuring = el.hasAttribute('data-measure-run')
    const n = Number(measuring ? el.dataset.measureIndex : el.dataset.runIndex)
    if (Number.isInteger(n) && n >= 0 && n < total) out.push({ n, el, measuring })
  }
  return out.sort((a, b) => a.n - b.n)
}

/** 每一份现在实际画在哪里。同样的第几栏、多高，版心一变像素就不一样，所以记的是像素，每次都重新算 */
const drawn = new WeakMap<Element, Start & { left: number }>()
/** 把一份放到第几栏、多高的地方。返回它是不是从别处挪过来的 */
function put(el: HTMLElement, { column, top }: Start, pitch: number): 'new' | 'moved' | 'same' {
  const was = drawn.get(el)
  const left = column * pitch
  const stays = !!was && was.column === column && Math.abs(was.top - top) <= 0.5
  if (stays && Math.abs(was.left - left) < 0.01) return 'same'
  el.style.left = `${left}px`
  if (!stays) (el.firstElementChild as HTMLElement).style.height = `${top}px`
  drawn.set(el, { column, top, left })
  return !was ? 'new' : stays ? 'same' : 'moved'
}
/** 画出来的和记着的对不上的第一份。都对得上是 -1 */
function staleRun(article: Element, seen: readonly Piece[], sp: Spots, total: number, pitch: number, columns: number): number {
  for (const { n, el } of seen) {
    const real = endOf(article, el, pitch)
    if (!real) continue
    const expected = n + 1 < total ? sp.starts[n + 1] : sp.ends[n]
    if (expected ? expected.column !== real.column || Math.abs(expected.top - real.top) > VERIFY_EPS : n === total - 1 && sp.cachedPages !== null && pagesTo(real, columns) !== sp.cachedPages) return n
  }
  return -1
}
/** 不知道该放在哪里的一份（选着字的远处一份，字体变了以后要重新排）：放到看不见的地方，不能盖在眼前的字上 */
const PARKED = -9999

/** 停在这里的一章有几页 */
const pagesTo = (end: Start | undefined, columns: number) => (end ? Math.floor(end.column / columns) + 1 : 1)

/** 收集当前页面不能回收的块索引（选区、焦点、当前展开/高亮/朗读句及扉页附近的块 0）。选区从头到尾的每一份都留着，复制时中间不缺字 */
function collectPinnedRuns(article: Element | null, runs: readonly Run[], extraPins: readonly number[]): number[] {
  const set = new Set<number>()
  for (const idx of extraPins) if (idx >= 0 && idx < runs.length) set.add(idx)
  const pinNode = (node: Node | null | undefined): number | undefined => {
    if (!node || !article) return
    const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-run-index]')
    if (!el || !article.contains(el)) return
    const idx = Number(el.dataset.runIndex)
    if (!Number.isInteger(idx) || idx < 0 || idx >= runs.length) return
    set.add(idx)
    return idx
  }
  const sel = typeof getSelection === 'function' ? getSelection() : null
  if (sel && !sel.isCollapsed) {
    const [a, b] = [pinNode(sel.anchorNode), pinNode(sel.focusNode)]
    if (a !== undefined && b !== undefined) for (let i = Math.min(a, b) + 1; i < Math.max(a, b); i++) set.add(i)
  }
  if (typeof document !== 'undefined' && document.activeElement && article?.contains(document.activeElement)) {
    pinNode(document.activeElement)
  }
  return [...set]
}

interface View extends Range {
  /** 哪一章、哪一种排版 */
  key: string
  look: string
  /** 停着的那一页还没有排到，先空着 */
  blank: boolean
  /** 离屏分批测算区间（长章翻页无缓存或后台计总页数用） */
  measure: Range | null
  /** 窗口之外需固定保留的块索引 */
  extra: number[]
  /** 往下滚的长章：每一份的上边离第一份多远，没有画的几段照它留空（buffer.ts） */
  tops: readonly number[]
  /** 当前排版/缓冲已稳定 */
  settled: boolean
  /** 从第几份排起，栏从它数起（local.ts）。null 是按整章从头排的位置摆 */
  local: number | null
  /** 从 local 换到整章的位置上一次加一，眼前的字不动，页码差 shift 页 */
  epoch: number
  shift: number
}
/** 这一章的头尾在第几页。还不知道是 null */
export interface Bounds {
  first: number | null
  last: number | null
}
const UNKNOWN: Bounds = { first: null, last: null }
const NO_TOPS: readonly number[] = []

export interface Runs {
  runs: readonly Run[]
  from: number
  to: number
  extra: readonly number[]
  measure: Range | null
  tops: readonly number[]
  blank: boolean
  /** 当前首屏已加载且不再处于空白等待 */
  ready: boolean
  /** 整章已测量完毕且缓冲稳定（有界挂载下总页数精确、缓存已就绪，挂载量保持有界） */
  whole: boolean
  /** 是否启用有界窗口挂载 */
  windowed: boolean
  /** 已经画着的字挪了位置，要重新找正在读的那一句 */
  moves: number
  /** 离屏测算时，正在画着的几份也要另外画一次：它们摆的位置和整章的不一样 */
  apart: boolean
  /** 一共几页。还不知道，或者眼前的页是从中间排起的，就是 null */
  pages: number | null
  /** 这一章的头尾在第几页，扉页也算。从中间排起时可以是负数 */
  bounds: Bounds
  /** 扉页在第几页。还不知道是 null */
  platePage: number | null
  /** 刚刚量出来的头尾。换了一章、换了排版，画面还没有跟上时，bounds 要晚一步 */
  edges(): Bounds
  /** 整章测量完成后，每一份在哪里、一共几页。眼前是从中间排起的也给 */
  exact(): Placed | null
  /** 从中间排起的换成了整章的位置：每换一次 epoch 加一，页码加 shift */
  epoch: number
  shift: number
  /** 手指正拖着这一页，后台的事先停下 */
  hold(on: boolean): void
  /** 指定页码（0 起）对应的已测块区间，供 O(可见页) 扫描使用 */
  runsOnPage(page: number): Range | null
  /** 缓存命中且无精确词级锚点时直接返回已知页码，避免首屏同步触发布局 */
  knownPage(sentence: number): number | null
  look: string
  /** 这一页上的字都画好了 */
  covers(page: number): boolean
  /** 通知当前所在页码（翻页模式下按 ±2 页滑动有界窗口并在过渡后回收远端块） */
  syncPage(page: number, expand?: boolean): void
  /** 滚到了哪里：长章往下滚时按它补前面、收后面。gliding 是程序自己在滑 */
  syncScroll(scrollTop: number, clientHeight: number, gliding: boolean): void
  /** 自己对位置时挪了多少。不是人在滚，不算方向和快慢 */
  shifted(by: number): void
  /** 离滚动区开头 top 到 bottom 的地方画着哪几份。整章都画着的短章不用它，是 null */
  runsIn(top: number, bottom: number): HTMLElement[] | null
  /** 画着的几份高度变了、已经排好还没有画到屏幕上时叫一声，由 useScroll 对位置 */
  resized: RefObject<(() => void) | null>
  /** 马上把全书的第几句画出来，不等慢慢补 */
  need(sentence: number): void
  /** 人已经要翻过去了，那一页还没有画好：马上补那一边，不等字体、图和过场 */
  reach(delta: number): void
  /** 要离开了：后台的事马上停下 */
  fold(): void
}

interface Input {
  track: RefObject<HTMLElement | null>
  book: string
  chapter: Chapter
  /** 书的语言，字体跟着它走 */
  lang: string
  /** 停在全书的第几句。还在扉页时小于 0 */
  at(): number
  /** 当前需要固定保留的句号（如展开、高亮、朗读中的句子） */
  pinnedSentences?: () => readonly number[]
  paged: boolean
  /** 正文前面有扉页，占一栏 */
  plate: boolean
  layout: ReaderLayout
  style: string
  /** 字体变了就换一个值，要重新量 */
  version: string
}

interface Spots {
  memory: string
  starts: (Start | undefined)[]
  ends: (Start | undefined)[]
  measuredTo: number
  fromCache: boolean
  verified: boolean
  cachedPages: number | null
}
const emptySpots = (memory: string): Spots => ({ memory, starts: [], ends: [], measuredTo: 0, fromCache: false, verified: false, cachedPages: null })

/**
 * 打开书、换章时只画眼前的几份，其余的在不忙的时候分批测量与准备。
 * 长章（超过 WINDOW_THRESHOLD 块）启用有界挂载窗口：
 * - 翻页模式保留位置元数据，DOM 常驻当前页前后各 2 页，后台用离屏小批次测出精确总页数与持久化缓存；
 *   没有存着的排版、又停在中间时，先从那一句所在的一份排起（local.ts），马上能读能翻；整章在后面另外排好；
 * - 滚动模式按累计高度留空（buffer.ts），只画眼前和前后几份。高度由 ResizeObserver 在排好以后告诉，不在滚动时去量。
 *   电脑上往滚的方向一次补一份，停稳以后再收；手机和平板一次换一整个窗口。
 */
export function useRuns({ track, book, lang, chapter, at, pinnedSentences, paged, plate, layout, style, version }: Input): Runs {
  const { id, blocks } = chapter
  const columns = layout.two ? 2 : 1
  const cuts = useRef<{ id: string; keys: ReadonlySet<string> } | null>(null)
  const runs = useMemo(() => {
    if (!blocks) return []
    const kept = cuts.current?.id === `${book}/${id}` ? cuts.current.keys : undefined
    const next = splits.get(blocks) ?? splitRuns(blocks, kept)
    splits.set(blocks, next)
    cuts.current = { id: `${book}/${id}`, keys: new Set(next.map((r) => r.key)) }
    return next
  }, [book, id, blocks])
  const total = runs.length
  const windowed = total > WINDOW_THRESHOLD
  const contentSig = useMemo(() => (blocks ? printOf(blocks) : ''), [blocks])
  const look = useMemo(() => (paged ? `${lookOf(layout, style, runs, { space: SPACE, content: contentSig })}/${plate}` : scrollLookOf(layout, style, contentSig)), [paged, layout, style, runs, plate, contentSig])
  const key = `${book}/${id}/${total > 0}`
  /** 停在第几份：眼前只有图时看图，不然看读到的那一句。都没有是 -1 */
  const seat = (): number => {
    const { picture } = useReader.getState()
    const block = picture ? (blocks ?? []).findIndex((b) => b.key === picture) : -1
    return block >= 0 ? runs.findIndex((r) => block >= r.from && block < r.to) : runWith(runs, at())
  }
  const memory = `${book}/${id}/${look}`
  const last = useMemo(() => {
    const found = paged ? lastPageOf(book) : null
    return found && found.chapter === id && found.look === look && found.starts.length === total ? found : null
  }, [paged, book, id, look, total])
  /** 存着的和画出来的对不上，这一次就不再用它 */
  const rejected = useRef('')
  const known: Placed | null = paged ? (placed.get(memory) ?? (rejected.current === memory ? null : last)) : null

  /** 每一份的位置、末端与滚动实测高度（回收 DOM 后仍然保留） */
  const spots = useRef<Spots>(emptySpots(''))
  /** 从中间排起的几份在哪里。换一种排版就是另一套 */
  const locals = useRef(new Map<string, Local>())
  const fontKey = `${lang}/${style}`
  const line = layout.fontSize * layout.lineHeight

  /** 电脑上往下滚：滚的时候多留几屏，停稳再收 */
  const roomy = useMemo(() => !paged && layout.side && hasMouse(), [paged, layout.side])
  /** 往下滚时每一种排版的高度。开合解析换了行宽，换回来还用原来量过的 */
  const talls = useRef(new Map<string, Tall>())
  /** 画面上现在用的那一种，和它的一个字占多大：换行宽时照比例换算 */
  const shownTall = useRef<{ chapter: string; tall: Tall; scale: number } | null>(null)
  const scale = (layout.fontSize * line) / textWidth(layout)
  // biome-ignore lint/correctness/useExhaustiveDependencies: memory 里写着所有会改变高度的东西，别的变了不用重算
  const tall = useMemo<Tall | null>(() => {
    if (paged || !windowed || !blocks) return null
    const old = talls.current.get(memory)
    let mine = old
    if (!mine) {
      const rowsOf = roughRows(runs, blocks, { em: textWidth(layout) / layout.fontSize, rows: Math.max(1, Math.floor(layout.height / line)) })
      const rough = runs.map((_, n) => rowsOf(n) * line)
      const was = shownTall.current
      mine = newTall(was?.chapter === `${book}/${id}` && was.tall.guess.length === total ? rescaled(was.tall, scale / was.scale, rough) : rough)
    }
    talls.current.delete(memory)
    talls.current.set(memory, mine)
    for (const key of talls.current.keys()) if (talls.current.size > LOCALS) talls.current.delete(key)
    return mine
  }, [paged, windowed, memory])
  /** 第一份的上边离滚动区开头多远：扉页、上边的留白、“上一章”。换过一次窗口才重新量一次 */
  const origin = useRef<number | null>(null)
  const currentPageRef = useRef(0)
  /** 刚翻过页、手指还拖着：后台的事等一等，不和动画抢 */
  const busyUntil = useRef(0)
  /** 后台的下一件事从什么时候开始等的。0 是没有在等 */
  const since = useRef(0)
  const held = useRef(false)
  const foldedRef = useRef(false)
  const recycleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** 从中间排起：先画那一句所在的一份和后面够一页的几份。排过、位置还留着的，照原来的摆 */
  const beginLocal = (here: number, sentence: number): Pick<View, 'from' | 'to' | 'local' | 'blank' | 'settled' | 'measure' | 'extra'> => {
    const base = { measure: null, extra: [], settled: false }
    const old = locals.current.get(memory)
    const [start, end] = [old?.starts[here], old?.ends[here]]
    if (old && start && end) {
      const page = pageOfColumn(start.column, columns)
      currentPageRef.current = page
      return { ...base, ...rangeOn(old.starts, page * columns, end.column, old.lo), local: old.origin, blank: false }
    }
    currentPageRef.current = 0
    const rowsOf = roughRows(runs, blocks ?? [], { em: textWidth(layout) / layout.fontSize, rows: Math.max(1, Math.floor(layout.height / line)) })
    const to = showing(rowsOf, here, sentence, total, Math.max(1, Math.floor(layout.height / line)) * columns)
    return { ...base, from: here, to, local: here, blank: !fontsReady(fontKey, blocks ?? [], runs[here]?.from ?? 0, runs[to - 1]?.to ?? 0) }
  }
  /** 翻回上一章的末尾：最后一份只有一两段时，连前一份一起，眼前不会只有几行字 */
  const tail = () => Math.max(0, total - ((runs[total - 1]?.size ?? 0) < 150 ? 2 : 1))

  const begin = (): View => {
    foldedRef.current = false
    const base = { key, look, measure: null as Range | null, extra: [] as number[], tops: tall?.tops ?? NO_TOPS, local: null, epoch: 0, shift: 0 }
    if (!total) return { ...base, from: 0, to: 0, blank: false, settled: false }
    const now = at()
    const { edge, picture } = useReader.getState()
    const seated = seat()
    const here = seated >= 0 ? seated : now < 0 && edge === 'end' ? total - 1 : 0
    if (!paged) {
      if (windowed) {
        // 滚动长章首屏先挂紧凑 2–3 块加快首屏出字，空闲后再平滑扩到稳态 5 块缓冲窗
        const r = rangeAround(runs, here, 160, 420)
        const steady = rangeAround(runs, here, 450, 900)
        return { ...base, ...r, blank: false, settled: !roomy && r.from <= steady.from && r.to >= steady.to }
      }
      const r = rangeAround(runs, here)
      return { ...base, ...r, blank: false, settled: r.from === 0 && r.to >= total }
    }
    if (known) {
      const seen = last && last.look === look && !picture && now >= last.first && now <= last.last ? last.page : null
      const pageOf = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      const [a, b] = seen !== null ? [seen, seen] : edge === 'end' ? [known.pages - 1, known.pages - 1] : seated < 0 ? [0, 0] : [pageOf(known.starts[here], 0), pageOf(known.starts[here + 1], known.pages - 1)]
      currentPageRef.current = a
      const r = rangeOn(known.starts, a * columns, b * columns + columns - 1)
      trace('path', known === last ? 'exact-persisted' : 'exact-session')
      return { ...base, ...r, blank: false, settled: r.from === 0 && r.to >= total }
    }
    const near = here < 2
    if (near) {
      const to = Math.min(total, here + 2)
      trace('path', 'near')
      return { ...base, from: 0, to, blank: false, settled: to >= total }
    }
    if (windowed) {
      trace('path', 'local')
      return { ...base, ...beginLocal(seated < 0 && edge === 'end' ? tail() : here, now) }
    }
    // 不太长的一章，中间没有缓存：首帧先让出绘制（保证点击反馈与解析面板立刻出字），随后按小批次离屏分栏测算
    trace('path', 'blank')
    return { ...base, from: 0, to: 0, blank: true, measure: null, settled: false }
  }

  const [state, setState] = useState(begin)
  let view = state
  if (view.key !== key) {
    view = begin()
    setState(view)
  } else if (view.look !== look || view.to > total) {
    // 换了字号、开合解析或改字：优先复用新排版的缓存，未命中时先让出首帧再小批测算，绝不阻塞面板或交互帧
    if (paged) {
      if (known) {
        view = begin()
      } else {
        const here = Math.max(0, seat())
        const base = { key, look, measure: null, extra: [], tops: NO_TOPS, local: null, epoch: 0, shift: 0 }
        if (here < CLOSE) {
          const to = Math.min(total, Math.max(here + 2, 2))
          view = { ...base, from: 0, to, blank: false, settled: to >= total }
        } else if (windowed) {
          view = { ...base, ...beginLocal(here, at()) }
        } else {
          view = { ...base, from: 0, to: 0, blank: true, settled: false }
        }
      }
    } else {
      const here = Math.max(0, seat())
      if (tall) {
        const steady = rangeAround(runs, here, 450, 900)
        // 电脑上只重排眼前的几份，别的先不画：点开解析、正文变窄时，这一帧要做的才少
        const [root, was] = [track.current, shownTall.current]
        const seen = roomy && root && origin.current !== null && was?.chapter === `${book}/${id}` && was.tall.guess.length === total ? refitted(was.tall.tops, tall.tops, root.scrollTop - origin.current, root.clientHeight) : null
        const r = seen && here >= seen.from && here < seen.to ? seen : rangeAround(runs, here, 160, 420)
        view = { key, look, ...r, tops: tall.tops, blank: false, measure: null, extra: [], settled: !roomy && r.from <= steady.from && r.to >= steady.to, local: null, epoch: 0, shift: 0 }
      } else {
        view = { ...view, look, to: Math.min(total, view.to), tops: NO_TOPS, local: null }
      }
    }
    setState(view)
  }

  const { from, to, blank, measure, extra, tops, settled, local, epoch, shift } = view
  const [moves, setMoves] = useState(0)
  /** 上一次摆的时候是第几次换位置：换的这一次每一份都挪了，可是眼前的字没有动 */
  const epochSeen = useRef(0)
  const [counted, setCounted] = useState({ memory: '', pages: 0 })
  const pages = local !== null ? null : counted.memory === memory ? counted.pages : (known?.pages ?? null)
  const [ends, setEnds] = useState<Bounds>(UNKNOWN)
  const stamp = useRef<unknown[]>([])
  const [again, setAgain] = useState(0)
  const first = useMemo<Start>(() => ({ column: plate ? 1 : 0, top: 0 }), [plate])
  const extraKey = extra.join(',')
  const measureFrom = measure?.from ?? -1
  const measureTo = measure?.to ?? -1

  const where = useRef({ at, seat })
  where.current = { at, seat }
  const pinsRef = useRef(pinnedSentences)
  pinsRef.current = pinnedSentences
  const range = useRef(view)
  range.current = view

  const moving = useMoving()
  const [readyKey, setReadyKey] = useState('')
  const [arrived, setArrived] = useState(0)
  /** 过场还在放，眼前又已经有字了：什么都先不做 */
  const waits = moving && !blank
  const prepared = readyKey === `${book}/${id}/${style}`
  /** 整章的字体都取到了。从中间排起时，离屏测算要等它：用别的字体量出来的页码是错的 */
  const [wholeFonts, setWholeFonts] = useState('')
  const loadingWhole = useRef('')

  /** 现在用的那一套位置：整章的，或者从中间排起的 */
  const placesOf = useCallback(
    (v: Pick<View, 'local'>): { starts: (Start | undefined)[]; ends: (Start | undefined)[]; lo: number } | null => {
      if (v.local === null) return spots.current.memory === memory ? { ...spots.current, lo: 0 } : null
      const mine = locals.current.get(memory)
      return mine?.origin === v.local ? mine : null
    },
    [memory],
  )
  /** 画着的这几份盖不盖得住第 page 页；盖不住的话，往前补还是往后补 */
  const lacks = useCallback(
    (v: View, page: number): -1 | 0 | 1 => {
      const places = placesOf(v)
      if (!places || v.to <= v.from) return 1
      const [firstCol, lastCol] = [page * columns, page * columns + columns - 1]
      const [start, end] = [places.starts[v.from], places.ends[v.to - 1]]
      if (v.to < total && !(end && end.column > lastCol)) return 1
      return v.from === 0 || (start && (start.column < firstCol || (start.column === firstCol && start.top === 0))) ? 0 : -1
    },
    [placesOf, total, columns],
  )
  const wider = useCallback((v: View, way: -1 | 1): View => (way < 0 ? (v.from > 0 ? { ...v, from: v.from - 1 } : v) : v.to < total ? { ...v, to: v.to + 1 } : v), [total])

  // 排好当前挂载的每一份与离屏测算批次。赶在 usePages 定位之前执行
  // biome-ignore lint/correctness/useExhaustiveDependencies: 任何影响排版与挂载范围的参数变化都要重新校准
  useLayoutEffect(() => {
    const article = track.current?.querySelector('article')
    if (!article || !total) return
    if (!paged) return

    const pitch = layout.width / columns
    const now = [memory, blocks, version, again, pitch]
    const fresh = now.some((x, i) => x !== stamp.current[i])
    const relaid = stamp.current[0] !== memory
    stamp.current = now

    if (relaid || spots.current.memory !== memory) {
      if (known && known.starts.length === total) {
        const s = known.starts.slice()
        const e: (Start | undefined)[] = new Array(total)
        for (let i = 0; i < total - 1; i++) e[i] = s[i + 1]
        spots.current = { ...emptySpots(memory), starts: s, ends: e, measuredTo: total, fromCache: true, cachedPages: known.pages }
      } else {
        spots.current = emptySpots(memory)
      }
    }
    // 从中间排起、字体还没有到：字先画在看不见的地方，到了再量
    if (blank && local !== null) return
    // 无缓存远跳时先完成 spots.current 重置，再等待字形就绪后开始测量分栏，保证与全量排版严格一致
    if (blank && !prepared) return

    const sp = spots.current
    const pieces = piecesIn(article, total)
    const seen = pieces.filter((x) => !x.measuring)
    let moved = false

    /**
     * 量出来的能不能记下来再用。要真的从这个高度画的：差半个像素以内 put 不会挪它，量到的是原来那个高度的。
     * 用到的字形也要都取到了；夹着图的字要等图，不记。
     */
    const sure = (n: number, el: Element, start: Start) => {
      const run = runs[n]
      return drawn.get(el)?.top === start.top && !!run && !!blocks && fontsReady(fontKey, blocks, run.from, run.to) && !blocks.slice(run.from, run.to).some((b) => b.type === 'text' && b.sentences.some((s) => s.marks.some((m) => m.type === 'image')))
    }
    /** 照整章的位置摆，没有量过的顺便量出停在哪里 */
    const placeExact = (list: readonly Piece[]) => {
      for (const { n, el, measuring } of list) {
        const next = n === 0 ? first : (sp.starts[n] ?? sp.ends[n - 1])
        if (!next) continue
        if (measuring) trace('measured', n)
        const done = put(el, next, pitch)
        if (done === 'moved' && !measuring && epochSeen.current === epoch) moved = true
        if (done !== 'same') {
          sp.starts[n] = next
          if (!sp.fromCache) sp.ends[n] = undefined
        }
        if (sp.fromCache || sp.ends[n] !== undefined) continue
        const measured = endOf(article, el, pitch)
        if (!measured) continue
        sp.ends[n] = measured
        if (sure(n, el, next)) record(memory, n, next, measured)
        if (n + 1 >= total) continue
        const prevStart = sp.starts[n + 1]
        if (!prevStart || prevStart.column !== measured.column || Math.abs(prevStart.top - measured.top) > 0.5) {
          sp.starts[n + 1] = measured
          sp.ends[n + 1] = undefined
        }
      }
    }
    /** 从中间排起：眼前的第一份不动，后面的接着排，前面的倒着对 */
    const placeLocal = (mine: Local, list: readonly Piece[]) => {
      const page = currentPageRef.current
      const on = rangeOn(mine.starts, page * columns, page * columns + columns - 1, mine.lo).from
      const at = list.some((x) => x.n === on) ? on : (list.find((x) => mine.starts[x.n])?.n ?? mine.origin)
      const height = article.clientHeight
      const place = (el: HTMLElement, start: Start) => {
        if (put(el, start, pitch) === 'moved') moved = true
      }
      for (const { n, el } of list) {
        if (n < at) continue
        const start = mine.starts[n]
        if (!start) {
          put(el, { column: PARKED, top: 0 }, pitch)
          continue
        }
        place(el, start)
        if (mine.ends[n]) continue
        trace('measured', n)
        const end = endOf(article, el, pitch)
        if (!end) continue
        setEnd(mine, n, end)
        if (sure(n, el, start)) record(memory, n, start, end)
      }
      for (const { n, el } of list.toReversed()) {
        if (n >= at) continue
        const next = mine.starts[n + 1]
        const fresh = !mine.starts[n]
        if (fresh && next) {
          trace('measured', n)
          const fit = fitBefore(next, line, height, (top) => {
            put(el, { column: 0, top }, pitch)
            return endOf(article, el, pitch)
          })
          if (fit) {
            mine.starts[n] = fit.start
            mine.ends[n] = fit.end
            mine.lo = Math.min(mine.lo, n)
            if (sure(n, el, fit.start)) record(memory, n, fit.start, fit.end)
          }
        }
        const start = mine.starts[n]
        // 刚才为了量它挪来挪去的，不算眼前的字动了
        if (!start) put(el, { column: PARKED, top: 0 }, pitch)
        else if (fresh) put(el, start, pitch)
        else place(el, start)
      }
      return at
    }

    let mine: Local | null = null
    if (local !== null) {
      const kept = locals.current.get(memory)
      mine = kept?.origin === local ? kept : newLocal(local)
      // 最近用过的放在最后，多出来的从最前面丢掉
      locals.current.delete(memory)
      locals.current.set(memory, mine)
      for (const old of locals.current.keys()) if (locals.current.size > LOCALS) locals.current.delete(old)
      const at = placeLocal(mine, seen)
      if (fresh) {
        // 字体到了、改了字：画着的几份和记下来的对一遍，不一样就从那里往外重新排
        const bad = seen.filter(({ n, el }) => {
          const [end, real] = [mine?.ends[n], endOf(article, el, pitch)]
          return end && real && (end.column !== real.column || Math.abs(end.top - real.top) > VERIFY_EPS)
        })
        const [before, after] = [bad.filter((x) => x.n < at).at(-1), bad.find((x) => x.n >= at)]
        if (after) forget(mine, after.n, at)
        if (before) forget(mine, before.n, at)
        if (after || before) {
          discard(memory)
          moved = true
          placeLocal(mine, seen)
        }
      }
      placeExact(pieces.filter((x) => x.measuring))
    } else {
      placeExact(pieces)
      // 字体到了、版心变了、又用上了以前排过的：先核对画出来的和记着的是不是一样，一样就接着用，不一样就重新排。
      // 字体还没有取到时量出来的不算数，等取到以后（arrived）再核对
      const trusted = !relaid || (!!known && !!blocks && fontsReady(fontKey, blocks, runs[from]?.from ?? 0, runs[to - 1]?.to ?? 0))
      const bad = fresh && trusted ? staleRun(article, seen, sp, total, pitch, columns) : -1
      if (bad >= 0) {
        const resetFrom = sp.fromCache ? 0 : bad
        placed.delete(memory)
        discard(memory)
        rejected.current = memory
        Object.assign(sp, { fromCache: false, verified: false, cachedPages: null, measuredTo: Math.min(sp.measuredTo, resetFrom) })
        setCounted({ memory: '', pages: 0 })
        for (let i = resetFrom; i < total; i++) {
          sp.ends[i] = undefined
          if (i > resetFrom) sp.starts[i] = undefined
        }
        trace('path', 'mismatch')
        if (resetFrom === 0 && from > 0) {
          // 眼前的字先从这里排起，整章在后面重新量，不用空着等
          const here = Math.max(0, where.current.seat())
          if (windowed) setState((v) => ({ ...v, ...beginLocal(here, where.current.at()), blank: false }))
          else setState((v) => ({ ...v, from: 0, to: 0, blank: true, measure: null, extra: [], settled: false }))
          setMoves((n) => n + 1)
          return
        }
        for (const { el } of seen) drawn.delete(el)
        moved = true
        placeExact(pieces)
      }
    }
    epochSeen.current = epoch

    if (!sp.fromCache) {
      let m = sp.measuredTo
      while (m < total && sp.ends[m] !== undefined) m++
      sp.measuredTo = m
    }

    if (sp.measuredTo >= total) {
      const count = sp.fromCache && sp.cachedPages !== null ? sp.cachedPages : pagesTo(sp.ends[total - 1], columns)
      setCounted((c) => (c.memory === memory && c.pages === count ? c : { memory, pages: count }))
      if (sp.starts[0]) keepPlaced(memory, { starts: sp.starts.slice(0, total) as Start[], pages: count })
    }
    if (mine) {
      // 眼前的一页一定要画全了才让人看见：少一份就再补一份，都在这一帧里
      const lack = lacks(range.current, currentPageRef.current)
      if (lack && mine.ends[to - 1]) setState((v) => (v.key === key && v.look === look && v.local === local ? wider(v, lack) : v))
    }
    const edge = edgesRef.current()
    setEnds((old) => (old.first === edge.first && old.last === edge.last ? old : edge))

    // 处于 blank 远跳扫描时，只要已测覆盖目标句所在整页，立刻切入目标页并清除 blank
    if (blank) {
      const seated = where.current.seat()
      const { edge } = useReader.getState()
      const here = seated >= 0 ? seated : edge === 'end' ? total - 1 : 0
      const targetStart = sp.starts[here]
      const targetEnd = sp.ends[here]
      if (sp.measuredTo >= total) {
        const p = edge === 'end' ? Math.max(0, pagesTo(sp.ends[total - 1], columns) - 1) : targetStart ? Math.floor(targetStart.column / columns) : 0
        currentPageRef.current = p
        const vis = windowed ? rangeOn(sp.starts, p * columns, p * columns + columns - 1) : { from: 0, to: total }
        setState((v) => ({ ...v, ...vis, blank: false, measure: null, settled: !windowed }))
      } else if (targetStart && targetEnd) {
        const p = Math.floor(targetStart.column / columns)
        const lastCol = p * columns + columns - 1
        // 确认目标页的各栏均已测完（最后一栏已越过，或已是章尾，或下一块已测）
        const pageReady = targetEnd.column > lastCol || here + 1 >= total || sp.measuredTo > here + 1
        if (pageReady) {
          currentPageRef.current = p
          const vis = rangeOn(sp.starts, p * columns, lastCol)
          setState((v) => ({ ...v, ...vis, blank: false, measure: null }))
        }
      }
    }

    if (moved) setMoves((n) => n + 1)
  }, [track, paged, total, memory, blocks, version, again, from, to, extraKey, measureFrom, measureTo, blank, prepared, local, epoch, layout.width, columns])

  // 往下滚：画着的几份排好以后，浏览器自己告诉它们多高。滚动时、换窗口时都不用去量，也就不会逼着它提前排版
  const resized = useRef<(() => void) | null>(null)
  const watching = useRef<{ observer: ResizeObserver; drawn: Map<number, HTMLElement> } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了一章、换了排版就换一个观察器，旧的不会再写进来
  useLayoutEffect(() => {
    if (paged || !total) return
    const words = textWidth(layout)
    const drawn = new Map<number, HTMLElement>()
    const observer = new ResizeObserver((entries) => {
      const seen = entries.flatMap(({ target, borderBoxSize, contentRect }) => {
        const n = Number((target as HTMLElement).dataset.runIndex)
        // 正拖着分隔线、刚拖过窗口时行宽是临时的，量到的不记
        return drawn.get(n) === target ? [[n, Math.abs(contentRect.width - words) <= 1 ? (borderBoxSize?.[0]?.blockSize ?? contentRect.height) : 0] as const] : []
      })
      const learned = tall && learnHeights(tall, seen)
      if (seen.length && (learned || !tall || seen.some(([, height]) => !height))) resized.current?.()
    })
    watching.current = { observer, drawn }
    if (tall) shownTall.current = { chapter: `${book}/${id}`, tall, scale }
    return () => {
      observer.disconnect()
      watching.current = null
    }
  }, [paged, total, tall, key, look])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了窗口才去找新画上的、拆掉的
  useLayoutEffect(() => {
    const now = watching.current
    const article = track.current?.querySelector('article')
    if (!now || !article) return
    origin.current = null
    const here = new Map<number, HTMLElement>()
    for (const el of article.children) if (el instanceof HTMLElement && el.dataset.runIndex !== undefined) here.set(Number(el.dataset.runIndex), el)
    for (const [n, el] of now.drawn) {
      if (here.get(n) === el) continue
      now.observer.unobserve(el)
      now.drawn.delete(n)
    }
    for (const [n, el] of here) {
      if (now.drawn.has(n)) continue
      now.drawn.set(n, el)
      now.observer.observe(el)
    }
  }, [track, paged, total, tall, key, look, from, to, extraKey, layout, blocks])

  const covered = useCallback(
    (page: number) => {
      const { from: f, to: t } = range.current
      const places = placesOf(range.current)
      return !!places && covers({ from: f, to: t }, total, places.starts[f], places.ends[t - 1], page * columns, page * columns + columns - 1)
    },
    [placesOf, total, columns],
  )

  /** 这一章的头尾在第几页。扉页占正文前面的一栏，两栏时它总在左边 */
  const edges = (): Bounds => {
    if (local === null) {
      const sp = spots.current
      const last = total && sp.memory === memory && sp.measuredTo >= total ? (sp.fromCache && sp.cachedPages !== null ? sp.cachedPages : pagesTo(sp.ends[total - 1], columns)) : (known?.pages ?? null)
      return { first: 0, last: last === null ? null : last - 1 }
    }
    const mine = locals.current.get(memory)
    if (mine?.origin !== local) return UNKNOWN
    const end = mine.ends[total - 1]
    // 开头的标题可能放不下，挪到了下一栏：看字真正在哪一栏
    const article = mine.starts[0] && track.current?.querySelector('article')
    const text = article && firstRect(article.querySelector(':scope > [data-run-index="0"] > :not(.lead)'))
    const column = article && text ? Math.floor((text.left - article.getBoundingClientRect().left + 4) / (layout.width / columns)) : mine.starts[0]?.column
    return { first: column === undefined ? null : pageOfColumn(column - (plate ? 1 : 0), columns), last: end ? pageOfColumn(end.column, columns) : null }
  }
  const edgesRef = useRef(edges)
  edgesRef.current = edges
  const edgesNow = useCallback(() => edgesRef.current(), [])

  // 优先为当前挂载的可见范围加载字形与插图；无缓存远跳时先加载整章字形以保证精确分栏
  useEffect(() => {
    const article = track.current?.querySelector('article')
    if (!blocks || !article || waits) return
    let live = true
    const done = () => {
      if (!live) return
      setReadyKey(`${book}/${id}/${style}`)
      if (local !== null) setState((v) => (v.key === key && v.look === look && v.local === local && v.blank ? { ...v, blank: false } : v))
    }
    const scanning = blank && local === null
    const startBlock = scanning ? 0 : (runs[Math.max(0, from)]?.from ?? 0)
    const endBlock = scanning ? blocks.length : (runs[Math.min(runs.length - 1, Math.max(from, to - 1))]?.to ?? blocks.length)
    void Promise.allSettled([loadFontsForRange(article, fontKey, blocks, startBlock, endBlock), loadImagesForRange(book, blocks, startBlock, endBlock)]).then(() => {
      done()
      // 往下滚时没有栏要核对，高度变了 ResizeObserver 会说
      if (live && paged) setArrived((n) => n + 1)
    })
    const timer = setTimeout(done, blank && local !== null ? NEARBY : ASSETS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [track, book, id, blocks, waits, paged, blank, style, fontKey, runs, from, to, local, key, look])

  /**
   * 电脑上往下滚的长章：眼前的都好了，就把整章用到的字体一次取来。
   * 每取到一个字体文件，浏览器都要把画着的正文全部重排、重画一遍。滚到新的一份才取，就会一边滚一边停。
   */
  const steady = roomy && !!tall && settled && prepared && !waits
  useEffect(() => {
    const article = track.current?.querySelector('article')
    if (!steady || !blocks || !article) return
    return whenIdle(() => void Promise.allSettled([loadFontsForRange(article, fontKey, blocks, 0, blocks.length)]))
  }, [track, steady, blocks, fontKey])

  // 字体/图到达后复核当前可见块（只扫已挂载的几块，不扫 76 块）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字体或布局变更后复查一次可见块
  useEffect(() => {
    if (!paged || blank) return
    const timer = setTimeout(() => {
      const article = track.current?.querySelector('article')
      if (!article) return
      const pitch = layout.width / columns
      const seen = piecesIn(article, total).filter((x) => !x.measuring)
      const mine = placesOf(range.current)
      const stale =
        range.current.local === null
          ? staleRun(article, seen, spots.current, total, pitch, columns) >= 0
          : seen.some(({ n, el }) => {
              const [end, real] = [mine?.ends[n], endOf(article, el, pitch)]
              return !!end && !!real && (end.column !== real.column || Math.abs(end.top - real.top) > VERIFY_EPS)
            })
      if (stale) setAgain((n) => n + 1)
    }, SETTLE)
    return () => clearTimeout(timer)
  }, [track, paged, blank, memory, arrived, version, settled, layout.width, columns, total, placesOf])

  // 后台分批测量与缓冲调度
  const turns = useRef(0)
  /** 不忙的时候再做：手指拖着、刚翻过去的动画还没有放完、刚点过时等一等，等太久了也做（pace.ts） */
  const whenQuiet = (work: (hurried: boolean) => void, patience: number): (() => void) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    since.current ||= performance.now()
    const step = () => {
      if (foldedRef.current) return
      const wait = { now: performance.now(), since: since.current, held: held.current, busyUntil: busyUntil.current, touched: lastTouch() }
      const rest = restFor(wait, patience)
      if (rest > 0) {
        timer = setTimeout(step, rest)
        return
      }
      trace('idle', wait.now - since.current)
      since.current = 0
      work(starved(wait))
    }
    const cancel = whenIdle(step)
    return () => {
      cancel()
      clearTimeout(timer)
    }
  }
  /**
   * 整章从头排，接着量下一批。以前从一样的高度量过的不用再量，直接接上（measured.ts）；
   * 最后一份总要真的量一次，章尾在第几页由它说了算。
   */
  const nextBatch = (hurried: boolean): Range => {
    const sp = spots.current
    if (sp.memory !== memory) return { from: 0, to: Math.min(total, 1) }
    let n = sp.measuredTo
    while (n < total - 1 && blocks && fontsReady(fontKey, blocks, runs[n]?.from ?? 0, runs[n]?.to ?? 0)) {
      const start = n === 0 ? first : sp.starts[n]
      const end = start && recall(memory, n, start)
      if (!start || !end) break
      trace('reused', n)
      sp.starts[n] = start
      sp.ends[n] = end
      sp.starts[n + 1] = end
      n++
    }
    sp.measuredTo = n
    return { from: n, to: Math.min(total, n + (hurried ? 1 : batchFor(each, MEASURE_BATCH))) }
  }
  /** 量这一批，记下用了多久。一口气做完才算得准，也不会拆到下一帧去 */
  const measureNow = (batch: Range, update: (v: View) => View) => {
    const start = performance.now()
    flushSync(() => setState(update))
    const took = performance.now() - start
    each = learned(each, batch.to - batch.from, took)
    trace('cost', took)
  }
  /** 整章排好了，眼前的字在两种排法里又正好一样：换到整章的位置上，页码差几页记在 shift 里。对不上就接着用原来的 */
  const rejoin = (): Partial<View> => {
    const cur = range.current
    const mine = locals.current.get(memory)
    const sp = spots.current
    if (cur.local === null || mine?.origin !== cur.local || sp.memory !== memory || sp.measuredTo < total) return {}
    const height = track.current?.querySelector('article')?.clientHeight ?? layout.height
    const by = agreement(mine, sp.starts, currentPageRef.current, columns, height - line + 0.5)
    return by === null ? {} : { local: null, epoch: cur.epoch + 1, shift: by }
  }
  const rejoinRef = useRef(rejoin)
  rejoinRef.current = rejoin
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每次测完一批后推进下一批
  useEffect(() => {
    if (!total || foldedRef.current) return
    if (paged) {
      const sp = spots.current
      // 1. blank 远跳扫描：等待字形就绪后用短宏任务分批测算（批间让出主线程）
      if (blank) {
        if (sp.memory === memory && sp.measuredTo >= total) {
          const seated = where.current.seat()
          const { edge } = useReader.getState()
          const here = seated >= 0 ? seated : edge === 'end' ? total - 1 : 0
          const targetStart = sp.starts[here]
          const p = edge === 'end' ? Math.max(0, pagesTo(sp.ends[total - 1], columns) - 1) : targetStart ? Math.floor(targetStart.column / columns) : 0
          currentPageRef.current = p
          const vis = windowed ? rangeOn(sp.starts, p * columns, p * columns + columns - 1) : { from: 0, to: total }
          setState((v) => (v.key === key && v.look === look && v.blank ? { ...v, ...vis, blank: false, measure: null, settled: !windowed } : v))
          return
        }
        if (!prepared) return
        // 眼前空着，人在等：不用让开
        const timer = setTimeout(() => {
          if (foldedRef.current) return
          const { from: nextFrom } = nextBatch(false)
          const batch = { from: nextFrom, to: Math.min(total, nextFrom + Math.max(2, batchFor(each, MEASURE_BATCH))) }
          measureNow(batch, (v) => (v.key === key && v.look === look && v.blank ? { ...v, measure: batch } : v))
        }, 0)
        return () => clearTimeout(timer)
      }
      if (waits || settled) {
        since.current = 0
        return
      }
      if (local !== null) {
        const same = (v: View) => v.key === key && v.look === look && v.local === local && !v.blank
        /** 先补紧挨着的两页，再远一页，往后的先补 */
        const missing = () => {
          for (const by of [1, -1, 2, -2]) {
            const way = lacks(range.current, currentPageRef.current + by)
            // 往后翻的那一页只看后面够不够，往前的只看前面
            if (way && way === Math.sign(by)) return way
          }
          return 0
        }
        const step = (hurried: boolean) => {
          const way = missing()
          if (way) {
            setState((v) => (same(v) ? wider({ ...v, measure: null }, way) : v))
            return
          }
          // 眼前几页都有了，再从头排整章。要等整章的字体，不然量出来的页码不对
          if (wholeFonts !== `${id}/${fontKey}`) {
            const article = track.current?.querySelector('article')
            if (!blocks || !article || loadingWhole.current === `${id}/${fontKey}`) return
            loadingWhole.current = `${id}/${fontKey}`
            void Promise.allSettled([loadFontsForRange(article, fontKey, blocks, 0, blocks.length), loadImagesForRange(book, blocks, 0, blocks.length, { inline: true })]).then(() => {
              loadingWhole.current = ''
              setWholeFonts(`${id}/${fontKey}`)
            })
            return
          }
          if (spots.current.memory === memory && spots.current.measuredTo >= total) {
            setState((v) => (same(v) ? { ...v, ...rejoin(), measure: null, settled: true } : v))
            return
          }
          const batch = nextBatch(hurried)
          measureNow(batch, (v) => (same(v) ? { ...v, measure: batch } : v))
        }
        return whenQuiet(step, missing() ? PATIENCE.neighbor : PATIENCE.chapter)
      }
      // 2. 缓存或全章起点已完整：长章每次空闲只多挂 1 块直至覆盖 ±2 页窗口，避免单帧连挂 4 块造成停顿尖峰
      if (sp.measuredTo >= total) {
        return whenQuiet(() => {
          const article = track.current?.querySelector('article') ?? null
          const pinRuns = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
          if (currentPageRef.current <= 2) pinRuns.push(0)
          const allPins = collectPinnedRuns(article, runs, pinRuns)
          if (windowed) {
            const target = windowForPage(sp.starts, total, currentPageRef.current, columns, 2)
            const merged = mergePinned(target, allPins, total)
            const cur = range.current
            if (cur.to < merged.range.to) {
              const nextTo = cur.to + 1
              const done = cur.from <= merged.range.from && nextTo >= merged.range.to
              setState((v) => (v.key === key && v.look === look ? { ...v, to: nextTo, extra: done ? merged.extra : v.extra, measure: null, settled: done } : v))
            } else if (cur.from > merged.range.from) {
              const nextFrom = cur.from - 1
              const done = nextFrom <= merged.range.from && cur.to >= merged.range.to
              setState((v) => (v.key === key && v.look === look ? { ...v, from: nextFrom, extra: done ? merged.extra : v.extra, measure: null, settled: done } : v))
            } else {
              setState((v) => (v.key === key && v.look === look ? { ...v, ...merged.range, extra: merged.extra, measure: null, settled: true } : v))
            }
          } else {
            // 短章：保持一次补 1 份直至全章，兼顾短章平滑开书
            const cur = range.current
            if (cur.from === 0 && cur.to >= total) {
              setState((v) => (v.key === key && v.look === look ? { ...v, measure: null, settled: true } : v))
            } else {
              const next = grown(cur, total, turns.current++)
              setState((v) => (v.key === key && v.look === look ? { ...v, ...next, measure: null, settled: next.from === 0 && next.to >= total } : v))
            }
          }
        }, PATIENCE.neighbor)
      }
      // 3. 仍有未测块：等待首屏字体/图就绪后，长章用离屏小批次推进总页数，短章按需补齐
      if (!prepared) return
      return whenQuiet((hurried) => {
        if (windowed) {
          if (spots.current.measuredTo >= total) return
          const batch = nextBatch(hurried)
          measureNow(batch, (v) => (v.key === key && v.look === look ? { ...v, measure: batch } : v))
        } else {
          const cur = range.current
          const next = grown(cur, total, turns.current++)
          setState((v) => (v.key === key && v.look === look ? { ...v, ...next } : v))
        }
      }, PATIENCE.chapter)
    }

    // 滚动模式：长章空闲时温和补足到有界 5 块稳态窗（绝不补到 76 块）；短章沿用温和补齐。电脑上的长章由 tidy 整理
    if (settled || !prepared || waits || (windowed && roomy)) return
    const root = track.current
    let timer: ReturnType<typeof setTimeout> | undefined
    let scrolled = Number.NEGATIVE_INFINITY
    const mark = () => {
      scrolled = performance.now()
    }
    root?.addEventListener('scroll', mark, { passive: true })
    const step = () => {
      if (foldedRef.current) return
      const cur = range.current
      if (windowed) {
        const seated = where.current.seat()
        const here = seated >= 0 ? seated : cur.from
        const target = rangeAround(runs, here, 450, 900)
        const wantTo = Math.max(cur.to, target.to)
        const wantFrom = Math.min(cur.from, target.from)
        if (cur.to >= wantTo && cur.from <= wantFrom) {
          setState((v) => (v.key === cur.key ? { ...v, settled: true } : v))
          return
        }
        const growUp = cur.to >= wantTo && cur.from > wantFrom
        const rest = scrolled + STILL - performance.now()
        if (growUp && rest > 0 && (root?.scrollTop ?? 0) > NEAR) {
          timer = setTimeout(step, rest)
          return
        }
        const next = growUp ? { from: cur.from - 1, to: cur.to } : { from: cur.from, to: cur.to + 1 }
        const done = next.from <= wantFrom && next.to >= wantTo
        setState((v) => (v.key === cur.key && v.from === cur.from && v.to === cur.to ? { ...v, ...next, tops: tall?.tops ?? NO_TOPS, settled: done } : v))
        return
      }
      const next = grown(cur, total, turns.current)
      const rest = scrolled + STILL - performance.now()
      if (next.from < cur.from && rest > 0 && (root?.scrollTop ?? 0) > NEAR) {
        timer = setTimeout(step, rest)
        return
      }
      turns.current++
      setState((v) => (v.key === cur.key && v.from === cur.from && v.to === cur.to ? { ...v, ...next, settled: next.from === 0 && next.to >= total } : v))
    }
    const cancel = whenIdle(step)
    return () => {
      cancel()
      clearTimeout(timer)
      root?.removeEventListener('scroll', mark)
    }
  }, [track, paged, windowed, blank, waits, settled, prepared, total, from, to, measureFrom, measureTo, counted.memory, key, look, runs, columns, memory, layout, tall, roomy, local, epoch, wholeFonts, fontKey, lacks, wider])

  useEffect(() => () => clearTimeout(recycleTimer.current), [])
  useEffect(watchTouch, [])
  // 不管怎么离开的（返回按钮、浏览器后退），画面一换就全部停下
  useLayoutEffect(() => {
    foldedRef.current = false
    return () => {
      foldedRef.current = true
      clearTimeout(recycleTimer.current)
    }
  }, [])

  /** 翻页后同步窗口：向前立即扩展覆盖缓冲页，远端回收延后至翻页动画结束 */
  const syncPage = useCallback(
    (page: number, expand = true) => {
      currentPageRef.current = page
      if (!paged || !windowed || foldedRef.current) return
      if (expand) busyUntil.current = performance.now() + RECYCLE_DELAY
      const places = placesOf(range.current)
      if (!places?.starts.length) return
      const inLocal = range.current.local !== null
      if (!expand) {
        // 刚定好停在哪一页：从中间排起的，这一页还缺一截就马上补上
        const lack = inLocal ? lacks(range.current, page) : 0
        if (lack) setState((v) => (v.key === key && v.look === look && !v.blank ? wider(v, lack) : v))
        return
      }
      /** 这一页前后各两页，加上不能收走的几份。位置还不知道的一份没有地方放，不算 */
      const wanted = () => {
        const now = placesOf(range.current)
        if (!now) return null
        const article = track.current?.querySelector('article') ?? null
        const pins = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
        if (range.current.local === null && currentPageRef.current <= 2) pins.push(0)
        return mergePinned(
          windowForPage(now.starts, total, currentPageRef.current, columns, 2, now.lo),
          collectPinnedRuns(article, runs, pins).filter((n) => now.starts[n]),
          total,
        )
      }
      const merged = wanted()
      if (!merged) return
      const cur = range.current
      // 1. 如当前窗口尚未覆盖即将到达的前后页，立刻向外扩展（不回收旧页，保证动画连贯）
      if (merged.range.from < cur.from || merged.range.to > cur.to) {
        const unionFrom = Math.min(cur.from, merged.range.from)
        const unionTo = Math.max(cur.to, merged.range.to)
        setState((v) => (v.key === key && v.look === look && !v.blank ? { ...v, from: unionFrom, to: unionTo, extra: merged.extra } : v))
      }
      // 从中间排起的，前后还没有排到的地方要接着补
      if (inLocal && [1, -1, 2, -2].some((by) => lacks(cur, page + by) === Math.sign(by))) setState((v) => (v.key === key && v.look === look && v.local !== null && v.settled ? { ...v, settled: false } : v))
      // 2. 翻页动画完成后再回收远离当前页的块，保证 DOM 挂载量保持有界
      clearTimeout(recycleTimer.current)
      const recycle = () => {
        if (foldedRef.current) return
        if (held.current) {
          recycleTimer.current = setTimeout(recycle, RECYCLE_DELAY)
          return
        }
        const final = wanted()
        if (!final) return
        const joined = rejoinRef.current()
        setState((v) => {
          if (v.key !== key || v.look !== look || v.blank) return v
          // 换位置和回收分两次做：换的那一次，画着的几份一份都不动
          if (joined.epoch !== undefined && v.local !== null) return { ...v, ...joined, measure: null, settled: false }
          if (v.from === final.range.from && v.to === final.range.to && v.extra.join(',') === final.extra.join(',')) return v
          return { ...v, ...final.range, extra: final.extra }
        })
      }
      recycleTimer.current = setTimeout(recycle, RECYCLE_DELAY)
    },
    [paged, windowed, placesOf, lacks, wider, track, runs, total, columns, key, look],
  )

  /** 第一份的上边离滚动区开头多远。换过窗口以后的第一次才量 */
  const originNow = useCallback((): number | null => {
    if (origin.current !== null) return origin.current
    const root = track.current
    const [n, el] = watching.current?.drawn.entries().next().value ?? []
    if (!root || !tall || !el || n === undefined) return null
    origin.current = el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - (tall.tops[n] ?? 0)
    return origin.current
  }, [track, tall])
  /** 换一个窗口。选着的字、开着的一句在外面的另外留着。眼前正缺字时 now 马上画，不等下一帧 */
  const slide = useCallback(
    (next: Range, now = false): boolean => {
      const pins = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
      const all = collectPinnedRuns(track.current?.querySelector('article') ?? null, runs, pins)
      const merged = roomy ? { range: next, extra: all.filter((n) => n < next.from || n >= next.to).sort((a, b) => a - b) } : mergePinned(next, all, total)
      const same = (v: View) => v.from === merged.range.from && v.to === merged.range.to && v.extra.join() === merged.extra.join()
      if (!tall || same(range.current)) return false
      const set = () => setState((v) => (v.key === key && v.look === look && !same(v) ? { ...v, ...merged.range, extra: merged.extra, tops: tall.tops } : v))
      if (now) flushSync(set)
      else set()
      return true
    },
    [track, runs, total, tall, roomy, key, look],
  )
  /** 上一次滚到哪里、什么时候、往哪边、多快 */
  const saw = useRef({ y: 0, at: Number.NEGATIVE_INFINITY, way: 0 as -1 | 0 | 1, speed: 0, filling: false })
  /** 等着整理。叫一声就不等了 */
  const tidying = useRef<(() => void) | null>(null)
  /** 还不能整理：字体没有到、过场还在放 */
  const early = useRef(true)
  early.current = !prepared || waits
  /** 电脑上停稳以后：前后各补到一屏，远处的收走。一次一份，人一动就让开 */
  const tidy = useCallback(() => {
    if (!roomy || !tall || tidying.current || foldedRef.current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let idle = () => {}
    const busy = () => Math.max(saw.current.at + STILL, lastTouch() + CLICKED) - performance.now()
    const step = () => {
      const wait = busy()
      if (wait > 0) timer = setTimeout(step, wait)
      else idle = whenIdle(work)
    }
    const work = () => {
      if (busy() > 0) return step()
      tidying.current = null
      const root = track.current
      const start = originNow()
      const cur = range.current
      if (foldedRef.current || early.current || !root || start === null || cur.key !== key || cur.look !== look) return
      if (slide(resting(cur, tall.tops, { y: root.scrollTop - start, h: root.clientHeight, way: 0, speed: 0 }))) return
      setState((v) => (v.key === key && v.look === look && !v.settled ? { ...v, settled: true } : v))
    }
    tidying.current = () => {
      clearTimeout(timer)
      idle()
      tidying.current = null
    }
    step()
  }, [track, roomy, tall, key, look, originNow, slide])
  // 换过一次窗口就接着看还缺不缺
  // biome-ignore lint/correctness/useExhaustiveDependencies: 窗口变了、字体到了、过场放完了都要接着整理
  useEffect(() => {
    if (prepared && !waits) tidy()
  }, [tidy, prepared, waits, from, to, extraKey])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了一章、换了排版，排着的旧整理就不做了
  useEffect(() => () => tidying.current?.(), [tidy])

  /** 滚到了这里：先看眼前缺不缺，再看前面够不够。只用记着的高度算，不问页面 */
  const syncScroll = useCallback(
    (scrollTop: number, clientHeight: number, gliding: boolean) => {
      if (!tall || foldedRef.current) return
      const start = originNow()
      const cur = range.current
      if (start === null || cur.key !== key || cur.look !== look || !clientHeight) return
      const y = scrollTop - start
      const tops = tall.tops
      if (!roomy) {
        if (gliding) return
        const margin = Math.max(clientHeight * 1.3, 900)
        const nearTop = cur.from > 0 && (tops[cur.from] ?? 0) - y > -margin
        const nearBottom = cur.to < total && (tops[cur.to] ?? 0) - y < clientHeight + margin
        if (nearTop || nearBottom) slide(rangeAround(runs, runAtY(tops, y + clientHeight * 0.4), 500, 1000), lacking(cur, tops, { y, h: clientHeight, way: 0, speed: 0 }))
        return
      }
      const last = saw.current
      const now = performance.now()
      const by = scrollTop - last.y
      if (Math.abs(by) >= 0.5) {
        const gap = now - last.at
        // 隔了一阵才又滚的，从头算快慢
        const speed = gap > STILL ? 0 : (Math.abs(by) / clientHeight / Math.max(4, gap)) * 1000
        saw.current = { y: scrollTop, at: now, way: by > 0 ? 1 : -1, speed: gap > STILL ? 0 : last.speed * 0.7 + speed * 0.3, filling: last.filling && by > 0 === last.way > 0 }
      }
      const sight = { y, h: clientHeight, way: saw.current.way, speed: saw.current.speed }
      const next = rolling(cur, runs, tops, sight, saw.current.filling)
      saw.current.filling = next.filling
      slide(next.range, lacking(cur, tops, sight))
      tidy()
    },
    [tall, roomy, total, runs, key, look, originNow, slide, tidy],
  )
  const shifted = useCallback((by: number) => {
    saw.current.y += by
  }, [])
  const runsIn = useCallback(
    (top: number, bottom: number): HTMLElement[] | null => {
      const start = tall && originNow()
      const drawn = watching.current?.drawn
      if (!tall || start === null || !drawn) return null
      const { from, to } = runsBetween(tall.tops, top - start, bottom - start)
      return Array.from({ length: to - from }, (_, i) => drawn.get(from + i)).filter((el) => el !== undefined)
    },
    [tall, originNow],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: beginLocal 每次画都新做，它用到的（字体、正文）也列在这里
  const need = useCallback(
    (sentence: number) => {
      const here = runWith(runs, sentence)
      const cur = range.current
      if (here < 0 || (here >= cur.from && here < cur.to && !cur.blank)) return
      // 已经在当前排版的 blank 扫描中时，不打断正在推进的测算批次
      if (paged && cur.blank && cur.local === null && cur.key === key && cur.look === look) return
      if (!paged) {
        // 电脑上先画那一句的前后，其余的停稳以后再补
        const next = roomy && windowed ? rangeAround(runs, here, 160, 420) : rangeAround(runs, here, windowed ? 450 : 160, windowed ? 900 : 600)
        flushSync(() => setState((v) => ({ ...v, ...next, tops: tall?.tops ?? NO_TOPS, extra: [], blank: false })))
        return
      }
      const sp = spots.current
      const starts = sp.memory === memory && sp.starts[here] ? sp.starts : (placed.get(memory)?.starts ?? last?.starts)
      const pageOf = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      const near = cur.local !== null && !cur.blank ? placesOf(cur) : null
      if (near?.starts[here] && here >= cur.from - 1 && here <= cur.to) {
        // 就在画着的几份旁边（连续朗读往下走）：接着用眼前的这一套，前后不错开
        const next = rangeOn(near.starts, pageOf(near.starts[here], 0) * columns, pageOf(near.ends[here] ?? near.starts[here], 0) * columns + columns - 1, near.lo)
        flushSync(() => setState((v) => ({ ...v, from: Math.min(v.from, next.from), to: Math.max(v.to, next.to), settled: false })))
        return
      }
      if (starts?.[here]) {
        const p = pageOf(starts[here], 0)
        currentPageRef.current = p
        const next = rangeOn(starts, p * columns, pageOf(starts[here + 1], p) * columns + columns - 1)
        flushSync(() => setState((v) => ({ ...v, ...next, blank: false, measure: null, settled: false, local: null })))
        return
      }
      const startFrom = sp.memory === memory ? sp.measuredTo : 0
      const far = here > startFrom + CLOSE
      if (far && windowed) {
        flushSync(() => setState((v) => ({ ...v, ...beginLocal(here, sentence) })))
      } else if (far) {
        flushSync(() => setState((v) => ({ ...v, from: 0, to: 0, blank: true, measure: null, extra: [], settled: false, local: null })))
      } else {
        flushSync(() => setState((v) => ({ ...v, from: 0, to: Math.min(total, here + 2), blank: false, measure: null, local: null })))
      }
    },
    [runs, paged, windowed, tall, roomy, memory, last, columns, total, layout, key, look, placesOf, fontKey, blocks],
  )

  const runsOnPage = useCallback(
    (page: number): Range | null => {
      const places = paged ? placesOf(range.current) : null
      if (!places?.starts.length) return null
      const r = rangeOn(places.starts, page * columns, page * columns + columns - 1, places.lo)
      return r.to > r.from ? r : null
    },
    [paged, placesOf, columns],
  )

  const reach = useCallback(
    (delta: number) => {
      const cur = range.current
      if (cur.key !== key || cur.blank) return
      if (cur.local !== null) {
        // 从中间排起的：缺哪一边就补哪一边，一次一份，补到那一页画全为止
        const lack = lacks(cur, currentPageRef.current + delta)
        if (lack) setState((v) => (v.key === key && !v.blank ? wider({ ...v, measure: null }, lack) : v))
        return
      }
      const sp = spots.current
      // 如果翻过去那一页已有已测起点，只立即挂载目标页必需块（零多余重排），缓冲页由空闲队列逐块补齐
      if (paged && sp.memory === memory && sp.measuredTo > 0) {
        const nextPage = Math.max(0, currentPageRef.current + delta)
        const target = windowForPage(sp.starts, total, nextPage, columns, 0)
        if (target.from < cur.from || target.to > cur.to) {
          setState((v) => (v.key === key && !v.blank ? { ...v, from: Math.min(v.from, target.from), to: Math.max(v.to, target.to) } : v))
          return
        }
        if (delta > 0 && sp.measuredTo < total) {
          const mFrom = sp.measuredTo
          setState((v) => (v.key === key && !v.blank ? { ...v, measure: { from: mFrom, to: Math.min(total, mFrom + 2) } } : v))
          return
        }
      }
      setState((v) => (v.key === key && !v.blank ? { ...v, ...grown(v, total, 0, delta) } : v))
    },
    [key, paged, memory, total, columns, lacks, wider],
  )

  const knownPage = useCallback(
    (sentence: number): number | null => {
      if (!paged || !total || range.current.local !== null) return null
      if (last && rejected.current !== memory && sentence >= last.first && sentence <= last.last) return last.page
      const sp = spots.current
      if (sp.memory !== memory || !sp.fromCache) return null
      const here = runWith(runs, sentence)
      if (here < 0) return null
      const s = sp.starts[here]
      const next = sp.starts[here + 1]
      if (!s) return null
      const p0 = Math.floor(s.column / columns)
      // 只有当整块都在同一页（或这是已知缓存的当前页起点）时才免测量直达，跨页块仍由 DOM 精确落页
      if (next && Math.floor(next.column / columns) === p0) return p0
      return null
    },
    [paged, total, last, memory, runs, columns],
  )

  const allMeasured = !paged || counted.memory === memory
  const bounds = local !== null ? ends : { first: 0, last: pages === null ? null : pages - 1 }
  const ready = !!blocks && !blank && (total === 0 || to > from)
  const whole = !!blocks && !blank && (total === 0 || (settled && allMeasured))

  return {
    runs,
    from,
    to,
    extra,
    measure,
    tops,
    blank,
    ready,
    whole,
    windowed,
    moves,
    apart: local !== null,
    pages: total ? pages : null,
    bounds,
    platePage: !plate ? null : local === null ? 0 : bounds.first,
    edges: edgesNow,
    exact: () => {
      const sp = spots.current
      if (sp.memory !== memory || sp.measuredTo < total || !sp.starts[0]) return null
      return { starts: sp.starts.slice(0, total) as Start[], pages: sp.fromCache && sp.cachedPages !== null ? sp.cachedPages : pagesTo(sp.ends[total - 1], columns) }
    },
    epoch,
    shift,
    hold: (on) => {
      held.current = on
    },
    runsOnPage,
    knownPage,
    look,
    covers: covered,
    syncPage,
    syncScroll,
    shifted,
    runsIn,
    resized,
    need,
    reach,
    fold: () => {
      foldedRef.current = true
      clearTimeout(recycleTimer.current)
    },
  }
}
