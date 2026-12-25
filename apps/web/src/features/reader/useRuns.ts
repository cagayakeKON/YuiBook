import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Chapter, type ChapterBlock, lastPageOf } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { useMoving } from '../../navigation.ts'
import { lastRect } from './dom.ts'
import { imageOf, measureImage } from './images.ts'
import { covers, grown, lookOf, type Range, type Run, rangeAround, rangeOn, runWith, type Start, splitRuns } from './runs.ts'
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

/** 书里的字体是用到哪些字就取哪些。先把这一章的都取来 */
async function loadFonts(article: Element, blocks: readonly ChapterBlock[]): Promise<void> {
  const [family] = getComputedStyle(article).fontFamily.split(',')
  const textOf = (heading: boolean) => [...new Set(blocks.flatMap((b) => (b.type === 'text' && (b.style === 'heading' || !heading) ? b.sentences.map((s) => s.text) : [])).join(''))].join('')
  await Promise.all([false, true].map((heading) => document.fonts.load(`${heading ? 700 : 500} 20px ${family}`, textOf(heading) || ' ')))
}
async function loadImages(bookId: string, blocks: readonly ChapterBlock[]): Promise<void> {
  const figures = blocks.flatMap((b) => (b.type === 'image' ? [b.file] : []))
  const letters = blocks.flatMap((b) => (b.type === 'text' ? b.sentences.flatMap((s) => s.marks.flatMap((m) => (m.type === 'image' && m.value ? [m.value] : []))) : []))
  await Promise.allSettled([
    ...figures.map((file) => imageOf(bookId, file)),
    ...[...new Set(letters)].map(async (file) => {
      const url = await imageOf(bookId, file)
      if (url) await measureImage(url)
    }),
  ])
}
/** 图和字体备不齐，最多等这么久。眼前还空着的时候不能等那么久 */
const PATIENCE = 1500
const HURRY = 250
/** 图和字体到了以后，过这么久再看一遍位置 */
const SETTLE = 200
/** 要去的地方就在后面几份里，就马上画；再远的一份一份排过去 */
const CLOSE = 3
/** 停下来不滚这么久，才往上面补：补的时候要对一次位置，会打断手指甩出去的滚动 */
const STILL = 160
/** 离画好的最上面只剩这么远了，不等停下也要补 */
const NEAR = 700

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

interface View extends Range {
  /** 哪一章、哪一种排版 */
  key: string
  look: string
  /** 停着的那一页还没有排到，先空着 */
  blank: boolean
}
export interface Runs {
  runs: readonly Run[]
  from: number
  to: number
  blank: boolean
  /** 整章都画好了 */
  whole: boolean
  /** 已经画着的字挪了位置，要重新找正在读的那一句 */
  moves: number
  /** 一共几页。还不知道就是 null */
  pages: number | null
  /** 刚刚量出来的页数。换了一章、换了排版，画面还没有跟上时，pages 要晚一步 */
  count(): number | null
  /** 整章画好以后，每一份在哪里 */
  starts: () => Start[] | null
  look: string
  /** 这一页上的字都画好了 */
  covers(page: number): boolean
  /** 马上把全书的第几句画出来，不等慢慢补 */
  need(sentence: number): void
  /** 人已经要翻过去了，那一页还没有画好：马上补那一边，不等字体、图和过场 */
  reach(delta: number): void
  /** 要离开了：不在眼前的都收起来，过场时不用管它们 */
  fold(): void
}
interface Input {
  track: RefObject<HTMLElement | null>
  book: string
  chapter: Chapter
  /** 停在全书的第几句。还在扉页时小于 0 */
  at(): number
  paged: boolean
  /** 正文前面有扉页，占一栏 */
  plate: boolean
  layout: ReaderLayout
  style: string
  /** 字体变了就换一个值，要重新量 */
  version: string
}

/**
 * 打开书、换章时只画眼前的几份，其余的在不忙的时候一份一份补上。
 * 有没有过场动画都一样：第一屏不等动画，动画也不等整章。
 */
export function useRuns({ track, book, chapter, at, paged, plate, layout, style, version }: Input): Runs {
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
  const look = useMemo(() => (paged ? `${lookOf(layout, style, runs)}/${plate}` : 'scroll'), [paged, layout, style, runs, plate])
  const key = `${book}/${id}/${total > 0}`
  const memory = `${book}/${id}/${look}`
  const last = useMemo(() => {
    const found = paged ? lastPageOf(book) : null
    return found && found.chapter === id && found.look === look && found.starts.length === total ? found : null
    // 只在打开、换排版时看一次，之后是自己存进去的
  }, [paged, book, id, look, total])
  const known: Placed | null = placed.get(memory) ?? last

  const begin = (): View => {
    const base = { key, look }
    if (!total) return { ...base, from: 0, to: 0, blank: false }
    const now = at()
    const { edge } = useReader.getState()
    const here = now >= 0 ? Math.max(0, runWith(runs, now)) : edge === 'end' ? total - 1 : 0
    if (!paged) return { ...base, ...rangeAround(runs, here), blank: false }
    if (known) {
      const seen = last && now >= last.first && now <= last.last ? last.page : null
      const pageOf = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      const [a, b] = seen !== null ? [seen, seen] : edge === 'end' ? [known.pages - 1, known.pages - 1] : now < 0 ? [0, 0] : [pageOf(known.starts[here], 0), pageOf(known.starts[here + 1], known.pages - 1)]
      return { ...base, ...rangeOn(known.starts, a * columns, b * columns + columns - 1), blank: false }
    }
    // 不知道停着的那一页从哪里开始，要从这一章的开头排过来
    const near = here < 2
    return { ...base, from: 0, to: near ? Math.min(total, here + 2) : 1, blank: !near }
  }
  const [state, setState] = useState(begin)
  let view = state
  if (view.key !== key) {
    view = begin()
    setState(view)
  } else if (view.look !== look || view.to > total) {
    // 换了字号、开了解析：画着的都留着。还没画全的，翻页时要从头排起才知道在哪一页
    const here = Math.max(0, runWith(runs, at()))
    const whole = view.from === 0 && view.to >= total
    view = paged && !whole ? { key, look, from: 0, to: Math.min(total, Math.max(view.to, here + 2)), blank: false } : { ...view, look, to: Math.min(total, view.to) }
    setState(view)
  }
  const { from, to, blank } = view
  const whole = total === 0 || (from === 0 && to >= total)

  /** 每一份从哪里开始、停在哪里 */
  const spots = useRef<{ memory: string; starts: (Start | undefined)[]; ends: (Start | undefined)[]; set: WeakMap<Element, Start> }>({ memory: '', starts: [], ends: [], set: new WeakMap() })
  const [moves, setMoves] = useState(0)
  /** 数出来的页数，写明是哪一章、哪种排版的：不能拿上一章的页数去管这一章 */
  const [counted, setCounted] = useState({ memory: '', pages: 0 })
  const pages = counted.memory === memory ? counted.pages : (known?.pages ?? null)
  const stamp = useRef<unknown[]>([])
  /** 图、字体真的到齐以后又看了一遍，发现有几份停下的地方变了 */
  const [again, setAgain] = useState(0)
  const first = useMemo<Start>(() => ({ column: plate ? 1 : 0, top: 0 }), [plate])
  // 排好每一份的位置。要赶在 usePages 找正在读的那一句之前
  // biome-ignore lint/correctness/useExhaustiveDependencies: 列出来的有一样变了，就要重新量
  useLayoutEffect(() => {
    const article = track.current?.querySelector('article')
    if (!article || !paged || !total) return
    const now = [memory, blocks, version, again]
    const fresh = now.some((x, i) => x !== stamp.current[i])
    const relaid = stamp.current[0] !== memory
    stamp.current = now
    if (relaid) spots.current = { memory, starts: [], ends: [], set: new WeakMap() }
    else if (fresh) spots.current.ends = []
    const { starts, ends, set } = spots.current
    const pitch = layout.width / columns
    const all = [...article.querySelectorAll<HTMLElement>(':scope > [data-run]')]
    // 换了排版时每一份都要重排。后面的先藏起来，等知道从哪里开始再排，不然每一份要排两次
    if (relaid) for (const el of all.slice(1)) el.style.contentVisibility = 'hidden'
    let moved = false
    let next = from === 0 ? first : known?.starts[from]
    all.forEach((el, i) => {
      const n = from + i
      const was = set.get(el)
      if (next && (!was || was.column !== next.column || Math.abs(was.top - next.top) > 0.5)) {
        if (was) moved = true
        el.style.left = `${next.column * pitch}px`
        ;(el.firstElementChild as HTMLElement).style.height = `${next.top}px`
        set.set(el, next)
        starts[n] = next
        ends[n] = undefined
      }
      if (relaid) el.style.contentVisibility = ''
      ends[n] ??= endOf(article, el, pitch)
      next = ends[n]
    })
    if (to >= total) {
      const count = pagesTo(ends[total - 1], columns)
      setCounted((c) => (c.memory === memory && c.pages === count ? c : { memory, pages: count }))
      if (from === 0) keepPlaced(memory, { starts: starts.slice(0, total) as Start[], pages: count })
    }
    if (moved) setMoves((n) => n + 1)
  }, [track, paged, total, memory, blocks, version, again, from, to])

  const range = useRef(view)
  range.current = view
  const covered = useCallback(
    (page: number) => {
      const { from, to } = range.current
      const { starts, ends } = spots.current
      return covers({ from, to }, total, starts[from], ends[to - 1], page * columns, page * columns + columns - 1)
    },
    [total, columns],
  )
  const where = useRef(at)
  where.current = at
  // 空着的时候排到了停着的那一页，就让它出来
  useLayoutEffect(() => {
    if (!blank) return
    const now = where.current()
    const here = runWith(runs, now)
    if (whole) return setState((v) => ({ ...v, blank: false }))
    if (here < 0 || here >= to) return
    const el = track.current?.querySelector(`[data-sentence="${now}"]`)?.getClientRects()[0]
    const left = track.current?.getBoundingClientRect().left ?? 0
    if (el && covered(Math.floor((el.left - left + 4) / layout.width))) setState((v) => ({ ...v, blank: false }))
  }, [blank, whole, runs, to, track, covered, layout.width])

  const moving = useMoving()
  const [ready, setReady] = useState('')
  const [arrived, setArrived] = useState(0)
  /** 过场还在放，眼前又已经有字了：什么都先不做 */
  const waits = moving && !blank
  // 图和字体先备好：晚来一张图、一批字体，画好的就要重排一次。解开一章用的字体也要零点几秒，所以等过场放完
  useEffect(() => {
    const article = track.current?.querySelector('article')
    if (!blocks || !article || waits) return
    let live = true
    const done = () => live && setReady(`${book}/${id}`)
    // 有一样没有拿到，也照样画
    void Promise.allSettled([loadFonts(article, blocks), loadImages(book, blocks)]).then(() => {
      done()
      if (live) setArrived((n) => n + 1)
    })
    const timer = setTimeout(done, range.current.blank ? HURRY : PATIENCE)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [track, book, id, blocks, waits])
  const prepared = ready === `${book}/${id}`
  // 字体说到了、图说好了，浏览器还要过一会儿才真的换上去。过一会儿再看一眼，挪了位置的重新量
  // biome-ignore lint/correctness/useExhaustiveDependencies: 列出来的有一样变了，就再看一遍
  useEffect(() => {
    if (!paged) return
    const timer = setTimeout(() => {
      const article = track.current?.querySelector('article')
      if (!article) return
      const { ends } = spots.current
      const { from } = range.current
      const stale = [...article.querySelectorAll(':scope > [data-run]')].some((el, i) => {
        const [was, end] = [ends[from + i], endOf(article, el, layout.width / columns)]
        return was && end && (was.column !== end.column || Math.abs(was.top - end.top) > 0.5)
      })
      if (stale) setAgain((n) => n + 1)
    }, SETTLE)
    return () => clearTimeout(timer)
  }, [track, paged, memory, arrived, version, whole, layout.width, columns])
  const turns = useRef(0)
  // 一次只补一份，补完让出来，点和翻页随时能插进来。离开或换章时没有补的就不补了
  // biome-ignore lint/correctness/useExhaustiveDependencies: from 和 to 变了，就是补好了一份，接着补下一份
  useEffect(() => {
    if (whole || !prepared || waits) return
    const root = track.current
    let cancel: () => void = () => undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let scrolled = Number.NEGATIVE_INFINITY
    const mark = () => {
      scrolled = performance.now()
    }
    if (!paged) root?.addEventListener('scroll', mark, { passive: true })
    const step = () => {
      const now = range.current
      const next = grown(now, total, turns.current)
      const rest = scrolled + STILL - performance.now()
      if (!paged && next.from < now.from && rest > 0 && (root?.scrollTop ?? 0) > NEAR) {
        timer = setTimeout(step, rest)
        return
      }
      turns.current++
      setState((v) => (v.key === now.key && v.from === now.from && v.to === now.to ? { ...v, ...next } : v))
    }
    cancel = whenIdle(step)
    return () => {
      cancel()
      clearTimeout(timer)
      root?.removeEventListener('scroll', mark)
    }
  }, [track, whole, prepared, waits, paged, total, from, to, key])

  const need = useCallback(
    (sentence: number) => {
      const here = runWith(runs, sentence)
      const now = range.current
      if (here < 0 || (here >= now.from && here < now.to && !now.blank)) return
      const starts = placed.get(memory)?.starts ?? last?.starts
      const page = (s: Start | undefined, or: number) => (s ? Math.floor(s.column / columns) : or)
      const to: Range = !paged ? rangeAround(runs, here) : starts ? rangeOn(starts, page(starts[here], 0) * columns, page(starts[here + 1], Number.POSITIVE_INFINITY) * columns + columns - 1) : { from: 0, to: Math.min(total, here + 2) }
      // 不知道那一句在第几页，又隔得远：先空着，排到了再出来
      const far = paged && !starts && here > (now.from === 0 ? now.to : 0) + CLOSE
      flushSync(() => setState((v) => ({ ...v, ...(far ? { from: 0, to: now.from === 0 ? now.to : 1 } : to), blank: far })))
    },
    [runs, memory, last, paged, columns, total],
  )
  return {
    runs,
    from,
    to,
    blank,
    whole,
    moves,
    pages: total ? pages : null,
    count: () => (total && to >= total && spots.current.memory === memory ? pagesTo(spots.current.ends[total - 1], columns) : (known?.pages ?? null)),
    starts: () => (whole && spots.current.memory === memory ? (spots.current.starts.slice(0, total) as Start[]) : null),
    look,
    covers: covered,
    need,
    reach: (delta) => setState((v) => (v.key === key && !v.blank ? { ...v, ...grown(v, total, 0, delta) } : v)),
    fold: () => {
      const root = track.current
      // Safari 的内核收起来反而要把分栏重排一遍，它本来也不会为过场重算整章的样式
      if (!root || CSS.supports('-webkit-nbsp-mode', 'space')) return
      const view = root.getBoundingClientRect()
      const away = [...root.querySelectorAll<HTMLElement>('article > [data-run]')].flatMap((el, i) => {
        const box = el.getBoundingClientRect()
        // 翻页时每一份都只有一页宽，字排在它右边的几栏里，要看它排到了哪一栏
        const { starts, ends } = spots.current
        const [start, end] = [starts[from + i], ends[from + i]]
        const pitch = layout.width / columns
        const left = paged && start ? view.left + start.column * pitch : box.left
        const right = paged && end ? view.left + (end.column + 1) * pitch : box.right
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
