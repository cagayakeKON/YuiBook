import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Chapter, type ChapterBlock, lastPageOf, SPACE } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { useMoving } from '../../navigation.ts'
import { lastRect } from './dom.ts'
import { imageOf, measureImage } from './images.ts'
import { contentHash, covers, estimateRunHeight, grown, lookOf, MEASURE_BATCH, mergePinned, type Range, type Run, rangeAround, rangeOn, runWith, type Start, splitRuns, WINDOW_THRESHOLD, windowForPage } from './runs.ts'
import { useReader } from './store.ts'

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

/** 字符去重（避免对整章数万字做 flatMap + join + Array 扩散） */
function uniqueTextInRange(blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number, headingOnly: boolean): string {
  const seen = new Set<string>()
  let out = ''
  const end = Math.min(blocks.length, toBlock)
  for (let i = Math.max(0, fromBlock); i < end; i++) {
    const b = blocks[i]
    if (b?.type !== 'text' || (headingOnly && b.style !== 'heading')) continue
    for (let j = 0; j < b.sentences.length; j++) {
      const text = b.sentences[j]?.text
      if (!text) continue
      for (const ch of text) {
        if (!seen.has(ch)) {
          seen.add(ch)
          out += ch
        }
      }
    }
  }
  return out || ' '
}

const loadedFontChars = new Map<string, Set<string>>()
const fontFamilyByStyle = new Map<string, string>()

function missingFontText(fontKey: string, text: string): string {
  const seen = loadedFontChars.get(fontKey)
  if (!seen) return text
  let out = ''
  for (const ch of text) if (!seen.has(ch)) out += ch
  return out
}

function recordLoadedFont(fontKey: string, text: string): void {
  let seen = loadedFontChars.get(fontKey)
  if (!seen) {
    seen = new Set()
    loadedFontChars.set(fontKey, seen)
  }
  for (const ch of text) seen.add(ch)
}

/** 先取当前可见范围用到的字形，避免首屏等待整章数万字去重；会话内已载入的字形与字体名直接跳过 */
async function loadFontsForRange(article: Element, styleKey: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number): Promise<void> {
  let family = fontFamilyByStyle.get(styleKey)
  if (!family) {
    family = getComputedStyle(article).fontFamily.split(',')[0] ?? ''
    if (family) fontFamilyByStyle.set(styleKey, family)
  }
  if (!family) return
  const bodyKey = `500:${family}`
  const headKey = `700:${family}`
  const bodyMissing = missingFontText(bodyKey, uniqueTextInRange(blocks, fromBlock, toBlock, false))
  const headMissing = missingFontText(headKey, uniqueTextInRange(blocks, fromBlock, toBlock, true))
  if (!bodyMissing && !headMissing) return
  const tasks: Promise<unknown>[] = []
  if (bodyMissing) tasks.push(document.fonts.load(`500 20px ${family}`, bodyMissing).then(() => recordLoadedFont(bodyKey, bodyMissing)))
  if (headMissing) tasks.push(document.fonts.load(`700 20px ${family}`, headMissing).then(() => recordLoadedFont(headKey, headMissing)))
  await Promise.all(tasks)
}

async function loadImagesForRange(bookId: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number): Promise<void> {
  const figures: string[] = []
  const letters = new Set<string>()
  const end = Math.min(blocks.length, toBlock)
  for (let i = Math.max(0, fromBlock); i < end; i++) {
    const b = blocks[i]
    if (!b) continue
    if (b.type === 'image') figures.push(b.file)
    else if (b.type === 'text') {
      for (const s of b.sentences) {
        for (const m of s.marks) if (m.type === 'image' && m.value) letters.add(m.value)
      }
    }
  }
  if (!figures.length && !letters.size) return
  await Promise.allSettled([
    ...figures.map((file) => imageOf(bookId, file)),
    ...[...letters].map(async (file) => {
      const url = await imageOf(bookId, file)
      if (url) await measureImage(url)
    }),
  ])
}

/** 图和字体备不齐，最多等这么久 */
const PATIENCE = 1500
/** 图和字体到了以后，过这么久再看一遍可见块位置 */
const SETTLE = 200
/** 要去的地方就在后面几份里，就马上画；再远的分批测算 */
const CLOSE = 3
/** 停下来不滚这么久，才往上面补：补的时候要对一次位置，会打断手指甩出去的滚动 */
const STILL = 160
/** 离画好的最上面只剩这么远了，不等停下也要补 */
const NEAR = 700
/** 翻页过渡（320ms）结束后再回收远端正文，避免动画中途卸载元素 */
const RECYCLE_DELAY = 380
/** 翻页缓存复用校验容差（CSS 像素） */
const VERIFY_EPS = 1.5

/** 翻页无缓存远跳及后台补测时每批同时测量的块数（WebKit 多栏重排更重，减半压低单次最差停顿） */
const measureBatchSize = (): number => (typeof CSS !== 'undefined' && CSS.supports('-webkit-nbsp-mode', 'space') ? 2 : MEASURE_BATCH)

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

/** 停在这里的一章有几页 */
const pagesTo = (end: Start | undefined, columns: number) => (end ? Math.floor(end.column / columns) + 1 : 1)

function sumSpacers(runs: readonly Run[], heights: readonly (number | undefined)[], from: number, to: number, layout: ReaderLayout): { topSpacer: number; bottomSpacer: number } {
  let topSpacer = 0
  for (let i = 0; i < from; i++) {
    const r = runs[i]
    if (r) topSpacer += heights[i] ?? estimateRunHeight(r, layout)
  }
  let bottomSpacer = 0
  for (let i = to; i < runs.length; i++) {
    const r = runs[i]
    if (r) bottomSpacer += heights[i] ?? estimateRunHeight(r, layout)
  }
  return { topSpacer: Math.round(topSpacer), bottomSpacer: Math.round(bottomSpacer) }
}

/** 收集当前页面不能回收的块索引（选区、焦点、当前展开/高亮/朗读句及扉页附近的块 0） */
function collectPinnedRuns(article: Element | null, runs: readonly Run[], extraPins: readonly number[]): number[] {
  const set = new Set<number>()
  for (const idx of extraPins) if (idx >= 0 && idx < runs.length) set.add(idx)
  const pinNode = (node: Node | null | undefined) => {
    if (!node || !article) return
    const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-run-index]')
    if (!el || !article.contains(el)) return
    const idx = Number(el.dataset.runIndex)
    if (Number.isInteger(idx) && idx >= 0 && idx < runs.length) set.add(idx)
  }
  const sel = typeof getSelection === 'function' ? getSelection() : null
  if (sel && !sel.isCollapsed) {
    pinNode(sel.anchorNode)
    pinNode(sel.focusNode)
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
  /** 滚动模式上下占位高度 */
  topSpacer: number
  bottomSpacer: number
  /** 当前排版/缓冲已稳定 */
  settled: boolean
}

export interface Runs {
  runs: readonly Run[]
  from: number
  to: number
  extra: readonly number[]
  measure: Range | null
  topSpacer: number
  bottomSpacer: number
  blank: boolean
  /** 当前首屏已加载且不再处于空白等待 */
  ready: boolean
  /** 整章已测量完毕且缓冲稳定（有界挂载下总页数精确、缓存已就绪，挂载量保持有界） */
  whole: boolean
  /** 是否启用有界窗口挂载 */
  windowed: boolean
  /** 已经画着的字挪了位置，要重新找正在读的那一句 */
  moves: number
  /** 一共几页。还不知道就是 null */
  pages: number | null
  /** 刚刚量出来的页数。换了一章、换了排版，画面还没有跟上时，pages 要晚一步 */
  count(): number | null
  /** 整章测量完成后，每一份在哪里 */
  starts: () => Start[] | null
  /** 指定页码（0 起）对应的已测块区间，供 O(可见页) 扫描使用 */
  runsOnPage(page: number): Range | null
  /** 缓存命中且无精确词级锚点时直接返回已知页码，避免首屏同步触发布局 */
  knownPage(sentence: number): number | null
  look: string
  /** 这一页上的字都画好了 */
  covers(page: number): boolean
  /** 通知当前所在页码（翻页模式下按 ±2 页滑动有界窗口并在过渡后回收远端块） */
  syncPage(page: number, expand?: boolean): void
  /** 通知当前滚动位置（长章滚动模式下按视口前后窗口滑动并保留测量占位高度） */
  syncScroll(scrollTop: number, clientHeight: number): void
  /** 马上把全书的第几句画出来，不等慢慢补 */
  need(sentence: number): void
  /** 人已经要翻过去了，那一页还没有画好：马上补那一边，不等字体、图和过场 */
  reach(delta: number): void
  /** 要离开了：取消后续补排，在非 WebKit 隐藏离屏块 */
  fold(): void
}

interface Input {
  track: RefObject<HTMLElement | null>
  book: string
  chapter: Chapter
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
  heights: (number | undefined)[]
  measuredTo: number
  fromCache: boolean
  verified: boolean
  cachedPages: number | null
  set: WeakMap<Element, Start>
}

/**
 * 打开书、换章时只画眼前的几份，其余的在不忙的时候分批测量与准备。
 * 长章（超过 WINDOW_THRESHOLD 块）启用有界挂载窗口：
 * - 翻页模式保留位置元数据，DOM 常驻当前页前后各 2 页，后台用离屏小批次测出精确总页数与持久化缓存；
 * - 滚动模式保留上下已测高度占位，随滚动平移窗口并配合锚点补偿，避免整章常驻。
 */
export function useRuns({ track, book, chapter, at, pinnedSentences, paged, plate, layout, style, version }: Input): Runs {
  const { id, blocks } = chapter
  const columns = layout.two ? 2 : 1
  const cuts = useRef<{ id: string; keys: ReadonlySet<string> } | null>(null)
  const runs = useMemo(() => {
    if (!blocks) return []
    const kept = cuts.current?.id === `${book}/${id}` ? cuts.current.keys : undefined
    const next = splitRuns(blocks, kept)
    cuts.current = { id: `${book}/${id}`, keys: new Set(next.map((r) => r.key)) }
    return next
  }, [book, id, blocks])
  const total = runs.length
  const windowed = total > WINDOW_THRESHOLD
  const contentSig = useMemo(() => (blocks ? contentHash(blocks) : ''), [blocks])
  const look = useMemo(() => (paged ? `${lookOf(layout, style, runs, { space: SPACE, content: contentSig })}/${plate}` : `scroll/${layout.width}/${layout.fontSize}/${layout.lineHeight}/${style}/${contentSig}`), [paged, layout, style, runs, plate, contentSig])
  const key = `${book}/${id}/${total > 0}`
  const memory = `${book}/${id}/${look}`
  const last = useMemo(() => {
    const found = paged ? lastPageOf(book) : null
    return found && found.chapter === id && found.look === look && found.starts.length === total ? found : null
  }, [paged, book, id, look, total])
  const known: Placed | null = paged ? (placed.get(memory) ?? last) : null

  /** 每一份的位置、末端与滚动实测高度（回收 DOM 后仍然保留） */
  const spots = useRef<Spots>({ memory: '', starts: [], ends: [], heights: [], measuredTo: 0, fromCache: false, verified: false, cachedPages: null, set: new WeakMap() })
  const currentPageRef = useRef(0)
  const foldedRef = useRef(false)
  const recycleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const begin = (): View => {
    foldedRef.current = false
    const base = { key, look, measure: null as Range | null, extra: [] as number[], topSpacer: 0, bottomSpacer: 0 }
    if (!total) return { ...base, from: 0, to: 0, blank: false, settled: false }
    const now = at()
    const { edge } = useReader.getState()
    const here = now >= 0 ? Math.max(0, runWith(runs, now)) : edge === 'end' ? total - 1 : 0
    if (!paged) {
      if (windowed) {
        // 滚动长章首屏先挂紧凑 2–3 块加快首屏出字，空闲后再平滑扩到稳态 5 块缓冲窗
        const r = rangeAround(runs, here, 160, 420)
        const heights = spots.current.memory === memory ? spots.current.heights : []
        const spacers = sumSpacers(runs, heights, r.from, r.to, layout)
        const steady = rangeAround(runs, here, 450, 900)
        return { ...base, ...r, ...spacers, blank: false, settled: r.from <= steady.from && r.to >= steady.to }
      }
      const r = rangeAround(runs, here)
      return { ...base, ...r, blank: false, settled: r.from === 0 && r.to >= total }
    }
    if (known) {
      const seen = last && now >= last.first && now <= last.last ? last.page : null
      const pageOf = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      const [a, b] = seen !== null ? [seen, seen] : edge === 'end' ? [known.pages - 1, known.pages - 1] : now < 0 ? [0, 0] : [pageOf(known.starts[here], 0), pageOf(known.starts[here + 1], known.pages - 1)]
      currentPageRef.current = a
      const r = rangeOn(known.starts, a * columns, b * columns + columns - 1)
      return { ...base, ...r, blank: false, settled: r.from === 0 && r.to >= total }
    }
    const near = here < 2
    if (near) {
      const to = Math.min(total, here + 2)
      return { ...base, from: 0, to, blank: false, settled: to >= total }
    }
    // 远处目标无缓存：首帧先让出绘制（保证点击反馈与解析面板立刻出字），随后按小批次离屏分栏测算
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
        const here = Math.max(0, runWith(runs, at()))
        if (here < CLOSE) {
          const to = Math.min(total, Math.max(here + 2, 2))
          view = { key, look, from: 0, to, blank: false, measure: null, extra: [], topSpacer: 0, bottomSpacer: 0, settled: to >= total }
        } else {
          view = { key, look, from: 0, to: 0, blank: true, measure: null, extra: [], topSpacer: 0, bottomSpacer: 0, settled: false }
        }
      }
    } else {
      const here = Math.max(0, runWith(runs, at()))
      if (windowed) {
        const r = rangeAround(runs, here, 160, 420)
        const spacers = sumSpacers(runs, [], r.from, r.to, layout)
        const steady = rangeAround(runs, here, 450, 900)
        view = { key, look, ...r, ...spacers, blank: false, measure: null, extra: [], settled: r.from <= steady.from && r.to >= steady.to }
      } else {
        view = { ...view, look, to: Math.min(total, view.to), topSpacer: 0, bottomSpacer: 0 }
      }
    }
    setState(view)
  }

  const { from, to, blank, measure, extra, topSpacer, bottomSpacer, settled } = view
  const [moves, setMoves] = useState(0)
  const [counted, setCounted] = useState({ memory: '', pages: 0 })
  const pages = counted.memory === memory ? counted.pages : (known?.pages ?? null)
  const stamp = useRef<unknown[]>([])
  const [again, setAgain] = useState(0)
  const first = useMemo<Start>(() => ({ column: plate ? 1 : 0, top: 0 }), [plate])
  const extraKey = extra.join(',')
  const measureFrom = measure?.from ?? -1
  const measureTo = measure?.to ?? -1

  const where = useRef(at)
  where.current = at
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

  // 排好当前挂载的每一份与离屏测算批次。赶在 usePages 定位之前执行
  // biome-ignore lint/correctness/useExhaustiveDependencies: 任何影响排版与挂载范围的参数变化都要重新校准
  useLayoutEffect(() => {
    const article = track.current?.querySelector('article')
    if (!article || !total) return
    if (!paged) {
      // 滚动模式：在同版式下持续记录当前挂载块的真实高度，供回收时精确占位
      if (spots.current.memory !== memory) {
        spots.current = { memory, starts: [], ends: [], heights: [], measuredTo: 0, fromCache: false, verified: true, cachedPages: null, set: new WeakMap() }
      }
      for (const el of article.querySelectorAll<HTMLElement>(':scope > [data-run]')) {
        const idx = Number(el.dataset.runIndex)
        if (Number.isInteger(idx) && idx >= 0 && idx < total) {
          const h = el.getBoundingClientRect().height
          if (h > 0) spots.current.heights[idx] = h
        }
      }
      return
    }

    const now = [memory, blocks, version, again]
    const fresh = now.some((x, i) => x !== stamp.current[i])
    const relaid = stamp.current[0] !== memory
    stamp.current = now

    if (relaid || spots.current.memory !== memory) {
      if (known && known.starts.length === total) {
        const s = known.starts.slice()
        const e: (Start | undefined)[] = new Array(total)
        for (let i = 0; i < total - 1; i++) e[i] = s[i + 1]
        spots.current = { memory, starts: s, ends: e, heights: [], measuredTo: total, fromCache: true, verified: false, cachedPages: known.pages, set: new WeakMap() }
      } else {
        spots.current = { memory, starts: [], ends: [], heights: [], measuredTo: 0, fromCache: false, verified: false, cachedPages: null, set: new WeakMap() }
      }
    } else if (fresh) {
      // 字体加载或二次核对触发：先检查可见块是否真的位移，未位移则零开销跳过，位移则从最早失效处重算
      const pitch = layout.width / columns
      const visEls = [...article.querySelectorAll<HTMLElement>(':scope > [data-run]')]
      let bad = -1
      for (const el of visEls) {
        const n = Number(el.dataset.runIndex)
        const expected = n + 1 < total ? spots.current.starts[n + 1] : spots.current.ends[n]
        const real = endOf(article, el, pitch)
        const mismatch = expected ? !!real && (expected.column !== real.column || Math.abs(expected.top - real.top) > VERIFY_EPS) : n === total - 1 && spots.current.cachedPages !== null && !!real && pagesTo(real, columns) !== spots.current.cachedPages
        if (mismatch) bad = bad < 0 ? n : Math.min(bad, n)
      }
      if (bad >= 0) {
        const wasCache = spots.current.fromCache
        placed.delete(memory)
        spots.current.fromCache = false
        spots.current.verified = false
        spots.current.cachedPages = null
        const resetFrom = wasCache ? 0 : bad
        spots.current.measuredTo = Math.min(spots.current.measuredTo, resetFrom)
        setCounted({ memory: '', pages: 0 })
        for (let i = resetFrom; i < total; i++) {
          spots.current.ends[i] = undefined
          if (i > resetFrom) spots.current.starts[i] = undefined
        }
        spots.current.set = new WeakMap()
        if (resetFrom === 0 && from > 0) {
          setState((v) => ({ ...v, from: 0, to: 0, blank: true, measure: null, extra: [], settled: false }))
          return
        }
      }
    }

    // 无缓存远跳时先完成 spots.current 重置，再等待字形就绪后开始测量分栏，保证与全量排版严格一致
    if (blank && !prepared) return

    const sp = spots.current
    const pitch = layout.width / columns
    const els: { n: number; el: HTMLElement; measuring: boolean }[] = []
    for (const el of article.querySelectorAll<HTMLElement>(':scope > [data-run], :scope > [data-measure-run]')) {
      const measuring = el.hasAttribute('data-measure-run')
      const n = Number(measuring ? el.dataset.measureIndex : el.dataset.runIndex)
      if (Number.isInteger(n) && n >= 0 && n < total) els.push({ n, el, measuring })
    }
    els.sort((a, b) => a.n - b.n)

    let moved = false
    for (const { n, el, measuring } of els) {
      const next = n === 0 ? first : (sp.starts[n] ?? sp.ends[n - 1])
      if (!next) continue
      const was = sp.set.get(el)
      if (!was || was.column !== next.column || Math.abs(was.top - next.top) > 0.5) {
        if (was && !measuring) moved = true
        el.style.left = `${next.column * pitch}px`
        ;(el.firstElementChild as HTMLElement).style.height = `${next.top}px`
        sp.set.set(el, next)
        sp.starts[n] = next
        if (!sp.fromCache) sp.ends[n] = undefined
      }

      if (!sp.fromCache) {
        if (sp.ends[n] === undefined) {
          const measured = endOf(article, el, pitch)
          if (measured) {
            sp.ends[n] = measured
            if (n + 1 < total) {
              const prevStart = sp.starts[n + 1]
              if (!prevStart || prevStart.column !== measured.column || Math.abs(prevStart.top - measured.top) > 0.5) {
                sp.starts[n + 1] = measured
                sp.ends[n + 1] = undefined
              }
            }
          }
        }
      }
    }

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

    // 处于 blank 远跳扫描时，只要已测覆盖目标句所在整页，立刻切入目标页并清除 blank
    if (blank) {
      const nowAt = where.current()
      const { edge } = useReader.getState()
      const here = nowAt >= 0 ? Math.max(0, runWith(runs, nowAt)) : edge === 'end' ? total - 1 : 0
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
  }, [track, paged, total, memory, blocks, version, again, from, to, extraKey, measureFrom, measureTo, blank, prepared])

  const covered = useCallback(
    (page: number) => {
      const { from: f, to: t } = range.current
      const { starts, ends } = spots.current
      return covers({ from: f, to: t }, total, starts[f], ends[t - 1], page * columns, page * columns + columns - 1)
    },
    [total, columns],
  )

  // 优先为当前挂载的可见范围加载字形与插图；无缓存远跳时先加载整章字形以保证精确分栏
  useEffect(() => {
    const article = track.current?.querySelector('article')
    if (!blocks || !article || waits) return
    let live = true
    const done = () => live && setReadyKey(`${book}/${id}/${style}`)
    const startBlock = blank ? 0 : (runs[Math.max(0, from)]?.from ?? 0)
    const endBlock = blank ? blocks.length : (runs[Math.min(runs.length - 1, Math.max(from, to - 1))]?.to ?? blocks.length)
    void Promise.allSettled([loadFontsForRange(article, style, blocks, startBlock, endBlock), loadImagesForRange(book, blocks, startBlock, endBlock)]).then(() => {
      done()
      if (live) setArrived((n) => n + 1)
    })
    const timer = setTimeout(done, PATIENCE)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [track, book, id, blocks, waits, blank, style, runs, from, to])

  // 字体/图到达后复核当前可见块（只扫已挂载的几块，不扫 76 块）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字体或布局变更后复查一次可见块
  useEffect(() => {
    if (!paged || blank) return
    const timer = setTimeout(() => {
      const article = track.current?.querySelector('article')
      if (!article) return
      const { ends, starts } = spots.current
      const pitch = layout.width / columns
      const stale = [...article.querySelectorAll<HTMLElement>(':scope > [data-run]')].some((el) => {
        const n = Number(el.dataset.runIndex)
        const expected = n + 1 < total ? starts[n + 1] : ends[n]
        const end = endOf(article, el, pitch)
        if (!end) return false
        if (expected) return expected.column !== end.column || Math.abs(expected.top - end.top) > VERIFY_EPS
        return n === total - 1 && spots.current.cachedPages !== null && pagesTo(end, columns) !== spots.current.cachedPages
      })
      if (stale) setAgain((n) => n + 1)
    }, SETTLE)
    return () => clearTimeout(timer)
  }, [track, paged, blank, memory, arrived, version, settled, layout.width, columns, total])

  // 后台分批测量与缓冲调度
  const turns = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每次测完一批后推进下一批
  useEffect(() => {
    if (!total || foldedRef.current) return
    const batch = measureBatchSize()
    if (paged) {
      const sp = spots.current
      // 1. blank 远跳扫描：等待字形就绪后用短宏任务分批测算（批间让出主线程）
      if (blank) {
        if (sp.memory === memory && sp.measuredTo >= total) {
          const nowAt = where.current()
          const { edge } = useReader.getState()
          const here = nowAt >= 0 ? Math.max(0, runWith(runs, nowAt)) : edge === 'end' ? total - 1 : 0
          const targetStart = sp.starts[here]
          const p = edge === 'end' ? Math.max(0, pagesTo(sp.ends[total - 1], columns) - 1) : targetStart ? Math.floor(targetStart.column / columns) : 0
          currentPageRef.current = p
          const vis = windowed ? rangeOn(sp.starts, p * columns, p * columns + columns - 1) : { from: 0, to: total }
          setState((v) => (v.key === key && v.look === look && v.blank ? { ...v, ...vis, blank: false, measure: null, settled: !windowed } : v))
          return
        }
        if (!prepared) return
        const nextFrom = sp.memory === memory ? sp.measuredTo : 0
        const nextTo = Math.min(total, nextFrom + batch)
        const timer = setTimeout(() => {
          if (foldedRef.current) return
          setState((v) => (v.key === key && v.look === look && v.blank ? { ...v, measure: { from: nextFrom, to: nextTo } } : v))
        }, 0)
        return () => clearTimeout(timer)
      }
      if (waits || settled) return
      // 2. 缓存或全章起点已完整：长章每次空闲只多挂 1 块直至覆盖 ±2 页窗口，避免单帧连挂 4 块造成停顿尖峰
      if (sp.measuredTo >= total) {
        const cancel = whenIdle(() => {
          if (foldedRef.current) return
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
        })
        return cancel
      }
      // 3. 仍有未测块：等待首屏字体/图就绪后，长章用离屏小批次推进总页数，短章按需补齐
      if (!prepared) return
      const cancel = whenIdle(() => {
        if (foldedRef.current) return
        if (windowed) {
          const nextFrom = spots.current.measuredTo
          if (nextFrom >= total) return
          const nextTo = Math.min(total, nextFrom + batch)
          setState((v) => (v.key === key && v.look === look ? { ...v, measure: { from: nextFrom, to: nextTo } } : v))
        } else {
          const cur = range.current
          const next = grown(cur, total, turns.current++)
          setState((v) => (v.key === key && v.look === look ? { ...v, ...next } : v))
        }
      })
      return cancel
    }

    // 滚动模式：长章空闲时温和补足到有界 5 块稳态窗（绝不补到 76 块）；短章沿用温和补齐
    if (settled || !prepared || waits) return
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
        const nowAt = where.current()
        const here = nowAt >= 0 ? Math.max(0, runWith(runs, nowAt)) : cur.from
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
        const heights = spots.current.memory === memory ? spots.current.heights : []
        const spacers = sumSpacers(runs, heights, next.from, next.to, layout)
        const done = next.from <= wantFrom && next.to >= wantTo
        setState((v) => (v.key === cur.key && v.from === cur.from && v.to === cur.to ? { ...v, ...next, ...spacers, settled: done } : v))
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
  }, [track, paged, windowed, blank, waits, settled, prepared, total, from, to, measureFrom, measureTo, counted.memory, key, look, runs, columns, memory, layout])

  useEffect(() => () => clearTimeout(recycleTimer.current), [])

  /** 翻页后同步窗口：向前立即扩展覆盖缓冲页，远端回收延后至翻页动画结束 */
  const syncPage = useCallback(
    (page: number, expand = true) => {
      currentPageRef.current = page
      if (!expand || !paged || !windowed || foldedRef.current) return
      const sp = spots.current
      if (sp.memory !== memory || sp.measuredTo === 0) return
      const article = track.current?.querySelector('article') ?? null
      const pinRuns = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
      if (page <= 2) pinRuns.push(0)
      const allPins = collectPinnedRuns(article, runs, pinRuns)
      const desired = windowForPage(sp.starts, total, page, columns, 2)
      const merged = mergePinned(desired, allPins, total)
      const cur = range.current
      // 1. 如当前窗口尚未覆盖即将到达的前后页，立刻向外扩展（不回收旧页，保证动画连贯）
      const needExpand = merged.range.from < cur.from || merged.range.to > cur.to
      if (needExpand) {
        const unionFrom = Math.min(cur.from, merged.range.from)
        const unionTo = Math.max(cur.to, merged.range.to)
        setState((v) => (v.key === key && v.look === look && !v.blank ? { ...v, from: unionFrom, to: unionTo, extra: merged.extra } : v))
      }
      // 2. 翻页动画完成后再回收远离当前页的块，保证 DOM 挂载量保持有界
      clearTimeout(recycleTimer.current)
      recycleTimer.current = setTimeout(() => {
        if (foldedRef.current) return
        const latestSp = spots.current
        if (latestSp.memory !== memory) return
        const latestArticle = track.current?.querySelector('article') ?? null
        const latestPins = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
        if (currentPageRef.current <= 2) latestPins.push(0)
        const activePins = collectPinnedRuns(latestArticle, runs, latestPins)
        const target = windowForPage(latestSp.starts, total, currentPageRef.current, columns, 2)
        const finalWin = mergePinned(target, activePins, total)
        setState((v) => {
          if (v.key !== key || v.look !== look || v.blank) return v
          if (v.from === finalWin.range.from && v.to === finalWin.range.to && v.extra.join(',') === finalWin.extra.join(',')) return v
          return { ...v, ...finalWin.range, extra: finalWin.extra }
        })
      }, RECYCLE_DELAY)
    },
    [paged, windowed, memory, track, runs, total, columns, key, look],
  )

  /** 滚动模式有界窗口平移：接近已挂载边界时采样当前块高并平滑换窗，保留锚点 */
  const syncScroll = useCallback(
    (scrollTop: number, clientHeight: number) => {
      if (paged || !windowed || foldedRef.current) return
      const article = track.current?.querySelector('article')
      if (!article) return
      const cur = range.current
      const sp = spots.current
      if (sp.memory !== memory) return
      // 先把当前已挂载块的真实高度记入缓存，回收后以实测高度占位
      for (const el of article.querySelectorAll<HTMLElement>(':scope > [data-run]')) {
        const idx = Number(el.dataset.runIndex)
        if (Number.isInteger(idx) && idx >= 0 && idx < total) {
          const h = el.getBoundingClientRect().height
          if (h > 0) sp.heights[idx] = h
        }
      }
      const mountedRuns = [...article.querySelectorAll<HTMLElement>(':scope > [data-run]')]
      if (!mountedRuns.length) return
      const firstBox = mountedRuns[0]?.getBoundingClientRect()
      const lastBox = mountedRuns.at(-1)?.getBoundingClientRect()
      if (!firstBox || !lastBox) return
      const margin = Math.max(clientHeight * 1.3, 900)
      const nearTop = cur.from > 0 && firstBox.top > -margin
      const nearBottom = cur.to < total && lastBox.bottom < clientHeight + margin
      if (!nearTop && !nearBottom) return
      // 找到当前处于视口中央附近的块，以此为新窗口中心
      const midY = clientHeight * 0.4
      let centerIdx = cur.from
      for (const el of mountedRuns) {
        const r = el.getBoundingClientRect()
        const idx = Number(el.dataset.runIndex)
        if (Number.isInteger(idx) && r.bottom >= 0) {
          centerIdx = idx
          if (r.top <= midY && r.bottom >= midY) break
        }
      }
      // 如果滚动条被快速拉动到占位区（mountedRuns 全在视口外），按高度累加定位目标块
      if (lastBox.bottom < 0 || firstBox.top > clientHeight) {
        let acc = 0
        for (let i = 0; i < total; i++) {
          const h = sp.heights[i] ?? estimateRunHeight(runs[i] as Run, layout)
          if (acc + h >= scrollTop + midY) {
            centerIdx = i
            break
          }
          acc += h
          centerIdx = i
        }
      }
      const desired = rangeAround(runs, centerIdx, 500, 1000)
      const pinRuns = (pinsRef.current?.() ?? []).map((s) => runWith(runs, s)).filter((r) => r >= 0)
      const allPins = collectPinnedRuns(article, runs, pinRuns)
      const merged = mergePinned(desired, allPins, total)
      if (merged.range.from === cur.from && merged.range.to === cur.to && merged.extra.join(',') === cur.extra.join(',')) return
      const spacers = sumSpacers(runs, sp.heights, merged.range.from, merged.range.to, layout)
      setState((v) => (v.key === key && v.look === look ? { ...v, ...merged.range, extra: merged.extra, ...spacers } : v))
    },
    [paged, windowed, track, memory, total, runs, layout, key, look],
  )

  const need = useCallback(
    (sentence: number) => {
      const here = runWith(runs, sentence)
      const cur = range.current
      if (here < 0 || (here >= cur.from && here < cur.to && !cur.blank)) return
      // 已经在当前排版的 blank 扫描中时，不打断正在推进的测算批次
      if (paged && cur.blank && cur.key === key && cur.look === look) return
      if (!paged) {
        const next = rangeAround(runs, here, windowed ? 450 : 160, windowed ? 900 : 600)
        const spacers = windowed ? sumSpacers(runs, spots.current.memory === memory ? spots.current.heights : [], next.from, next.to, layout) : { topSpacer: 0, bottomSpacer: 0 }
        flushSync(() => setState((v) => ({ ...v, ...next, ...spacers, extra: [], blank: false })))
        return
      }
      const sp = spots.current
      const starts = sp.memory === memory && sp.starts[here] ? sp.starts : (placed.get(memory)?.starts ?? last?.starts)
      const pageOf = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      if (starts?.[here]) {
        const p = pageOf(starts[here], 0)
        currentPageRef.current = p
        const next = rangeOn(starts, p * columns, pageOf(starts[here + 1], p) * columns + columns - 1)
        flushSync(() => setState((v) => ({ ...v, ...next, blank: false, measure: null, settled: false })))
        return
      }
      const startFrom = sp.memory === memory ? sp.measuredTo : 0
      const far = here > startFrom + CLOSE
      if (far) {
        flushSync(() => setState((v) => ({ ...v, from: 0, to: 0, blank: true, measure: null, extra: [], settled: false })))
      } else {
        flushSync(() => setState((v) => ({ ...v, from: 0, to: Math.min(total, here + 2), blank: false, measure: null })))
      }
    },
    [runs, paged, windowed, memory, last, columns, total, layout, key, look],
  )

  const runsOnPage = useCallback(
    (page: number): Range | null => {
      const sp = spots.current
      if (!paged || sp.memory !== memory || !sp.starts.length) return null
      const r = rangeOn(sp.starts, page * columns, page * columns + columns - 1)
      return r.to > r.from ? r : null
    },
    [paged, memory, columns],
  )

  const reach = useCallback(
    (delta: number) => {
      const cur = range.current
      if (cur.key !== key || cur.blank) return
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
          setState((v) => (v.key === key && !v.blank ? { ...v, measure: { from: mFrom, to: Math.min(total, mFrom + measureBatchSize()) } } : v))
          return
        }
      }
      setState((v) => (v.key === key && !v.blank ? { ...v, ...grown(v, total, 0, delta) } : v))
    },
    [key, paged, memory, total, columns],
  )

  const knownPage = useCallback(
    (sentence: number): number | null => {
      if (!paged || !total) return null
      if (last && sentence >= last.first && sentence <= last.last) return last.page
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
  const ready = !!blocks && !blank && (total === 0 || to > from)
  const whole = !!blocks && !blank && (total === 0 || (settled && allMeasured))

  return {
    runs,
    from,
    to,
    extra,
    measure,
    topSpacer,
    bottomSpacer,
    blank,
    ready,
    whole,
    windowed,
    moves,
    pages: total ? pages : null,
    count: () => (total && spots.current.memory === memory && spots.current.measuredTo >= total ? (spots.current.fromCache && spots.current.cachedPages !== null ? spots.current.cachedPages : pagesTo(spots.current.ends[total - 1], columns)) : (known?.pages ?? null)),
    starts: () => (spots.current.memory === memory && spots.current.measuredTo >= total ? (spots.current.starts.slice(0, total) as Start[]) : null),
    runsOnPage,
    knownPage,
    look,
    covers: covered,
    syncPage,
    syncScroll,
    need,
    reach,
    fold: () => {
      foldedRef.current = true
      clearTimeout(recycleTimer.current)
      const root = track.current
      if (!root || CSS.supports('-webkit-nbsp-mode', 'space')) return
      const viewBox = root.getBoundingClientRect()
      const away = [...root.querySelectorAll<HTMLElement>('article > [data-run]')].flatMap((el) => {
        const idx = Number(el.dataset.runIndex)
        const box = el.getBoundingClientRect()
        const { starts, ends } = spots.current
        const [start, end] = [starts[idx], ends[idx]]
        const pitch = layout.width / columns
        const left = paged && start ? viewBox.left + start.column * pitch : box.left
        const right = paged && end ? viewBox.left + (end.column + 1) * pitch : box.right
        const seen = left < innerWidth && right > 0 && (paged || (box.top < innerHeight && box.bottom > 0))
        return seen ? [] : [{ el, height: box.height }]
      })
      for (const { el, height } of away) {
        if (!paged) el.style.height = `${height}px`
        el.style.contentVisibility = 'hidden'
      }
    },
  }
}
