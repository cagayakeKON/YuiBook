import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Book, Chapter } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { attempt } from '../../errors.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { motion } from '../../theme/index.ts'
import { player, usePlayer } from '../player/index.ts'
import { allSentences, firstRect, indexIn, lastRect, pictureOf, sentenceOf, wordOf } from './dom.ts'
import { anchorWord, reader, useReader } from './store.ts'
import type { Position } from './usePages.ts'
import type { Runs } from './useRuns.ts'
import { type Bounds, elementBounds, intersects, readingArea, readingIndex, revealOffset } from './visible.ts'

/** 正在读的那句停在离顶上两成多的地方 */
const REST = 0.22
/** 在屏幕里看得见 */
const onScreen = (top: number | undefined): top is number => top !== undefined && top > 0 && top < innerHeight
/** 这么久没有再滚动，就算滑完了 */
const SETTLED = 140
/** 滚动期间每隔这么多像素通知一次书签/读完复核，避免每帧触发整个阅读页 React 重渲染 */
const VIEW_BUCKET = 120

/** 只收集与当前可视阅读区纵向相交的 1–2 个块里的句子，使滚动扫描成本与整章长度解耦 */
function visibleScrollSentences(root: HTMLElement, area: Bounds): HTMLElement[] {
  const article = root.querySelector('article')
  if (!article) return allSentences(root)
  const runEls = [...article.querySelectorAll<HTMLElement>(':scope > [data-run]')]
  if (runEls.length <= 2) return allSentences(root)
  const topBound = area.top - 40
  const bottomBound = area.bottom + 40
  let lo = 0
  let hi = runEls.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((runEls[mid]?.getBoundingClientRect().bottom ?? 0) <= topBound) lo = mid + 1
    else hi = mid
  }
  const out: HTMLElement[] = []
  for (let i = lo; i < runEls.length; i++) {
    const el = runEls[i]
    if (!el) break
    const r = el.getBoundingClientRect()
    if (r.top >= bottomBound) break
    for (const s of el.querySelectorAll<HTMLElement>('[data-sentence]')) out.push(s)
  }
  return out.length ? out : allSentences(root)
}

/** 眼前哪张图露出来得最多 */
function pictureIn(root: HTMLElement, area: Bounds): string | null {
  let best: { block: string; shown: number } | null = null
  for (const el of root.querySelectorAll<HTMLElement>('[data-block]')) {
    const { top, bottom } = el.getBoundingClientRect()
    const shown = Math.min(area.bottom, bottom) - Math.max(area.top, top)
    if (el.dataset.block && shown > (best?.shown ?? 0)) best = { block: el.dataset.block, shown }
  }
  return best?.block ?? null
}
/** 眼前的那一句，或者那张图，和它的高度 */
type Anchor = { top: number } & ({ id: string } | { block: string })

interface Input {
  track: RefObject<HTMLDivElement | null>
  book: Book
  chapter: Chapter
  previous: Chapter | undefined
  next: Chapter | undefined
  /** 这一章的前面放着扉页 */
  plate: boolean
  layout: ReaderLayout
  /** 正在往下滚。翻页时用不着 */
  active: boolean
  /** 字体变了就换一个值，要重新量 */
  version: string
  /** 画好了哪几份 */
  flow: Runs
}
/** 正文上下滚动。往下滚时书眉和播放条收起来，往上滚一点就回来 */
export function useScroll({ track, book, chapter, previous, next, plate, layout, active, version, flow }: Input): Position & { offset: number; atTop: boolean; calm: boolean; wake(): void; reveal(instant?: boolean): void } {
  const [view, setView] = useState({ offset: 0, atTop: true })
  const [calm, setCalm] = useState(false)
  const ready = chapter.blocks !== null
  const { runs, syncScroll } = flow
  /** 上次自己滚动的时间。自己滚的不算用户在读，书眉不收 */
  const auto = useRef(0)
  /** 开合解析之前，点的那个词在屏幕上的高度 */
  const held = useRef<number | undefined>(undefined)
  /** 点开一句之前，那一句在屏幕上的高度。收起来时回到这里；用户自己滚过就不算了 */
  const home = useRef<{ id: string; top: number } | null>(null)
  /** 字体后来才装好、或上方补/回收块时，靠它把画面留在原处 */
  const anchor = useRef<Anchor | null>(null)

  /** 无论解释是否打开，始终用原句定位。 */
  const topOf = useCallback(
    (index: number) => {
      const root = track.current
      return root ? firstRect(sentenceOf(root, index, runs))?.top : undefined
    },
    [track, runs],
  )
  const topOfAnchor = useCallback(
    (a: Anchor) => {
      if ('id' in a) return topOf(book.indexOf(a.id))
      return track.current ? firstRect(pictureOf(track.current, a.block))?.top : undefined
    },
    [track, book, topOf],
  )

  /** 正在自己滑动。途中改位置会让它停在半路，所以先记下 late，滑完再用 again 对一次 */
  const gliding = useRef<{ again?: (() => void) | undefined; late: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wait = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const done = gliding.current
      gliding.current = null
      if (done?.late) done.again?.()
    }, SETTLED)
  }, [])
  const glide = useCallback(
    (by: number, again?: () => void) => {
      const smooth = !prefersReducedMotion()
      auto.current = Date.now()
      gliding.current = smooth ? { again, late: false } : null
      if (smooth) wait()
      track.current?.scrollBy({ top: by, behavior: smooth ? 'smooth' : 'auto' })
    },
    [track, wait],
  )

  const jump = useCallback(
    (index: number, smooth = false) => {
      const top = topOf(index)
      if (!track.current || top === undefined) return
      auto.current = Date.now()
      const area = readingArea(track.current)
      const by = top - Math.max(area.top + 8, area.bottom * REST)
      if (smooth) glide(by, () => jump(index, true))
      else track.current.scrollTop += by
    },
    [track, topOf, glide],
  )
  const here = useCallback(() => {
    const root = track.current
    const state = useReader.getState()
    const selected = book.indexOf(state.open?.id ?? state.anchor?.id)
    if (!root) return selected
    const area = readingArea(root)
    if (selected >= 0) {
      const curEl = sentenceOf(root, selected, runs)
      if (curEl && intersects(area, curEl.getBoundingClientRect())) return selected
    }
    const page = plate && (root.firstElementChild?.getBoundingClientRect().bottom ?? 0) > area.bottom - 8
    if (page) return -1
    const sentences = visibleScrollSentences(root, area)
    const i = readingIndex(area, sentences, -1, false)
    return indexIn(sentences[i])
  }, [track, book, plate, runs])
  /** 眼前读到哪一句；一句也看不见、只有图时，是哪张图。停在扉页上两样都没有 */
  const standing = useCallback((): { index: number; picture: string | null } => {
    const root = track.current
    const none = { index: -1, picture: null }
    if (!root) return none
    const area = readingArea(root)
    const { picture, moved, open } = useReader.getState()
    // 刚打开、还没有滚过：还是上次停着的那张图，哪怕图的旁边露出了几个字
    const kept = picture && !moved && !open ? pictureOf(root, picture) : null
    if (kept && intersects(area, kept.getBoundingClientRect())) return { index: -1, picture }
    const index = here()
    if (index >= 0) return { index, picture: null }
    return plate && root.scrollTop < innerHeight * 0.6 ? none : { index: -1, picture: pictureIn(root, area) }
  }, [track, plate, here])
  const remember = useCallback(() => {
    if (!track.current) return
    const now = standing()
    const id = book.ids[now.index]
    const place = id ? { id } : now.picture ? { block: now.picture } : null
    const top = place ? topOfAnchor({ ...place, top: 0 }) : undefined
    anchor.current = place && top !== undefined ? { ...place, top } : null
    return now
  }, [track, book, topOfAnchor, standing])
  const reveal = useCallback(
    (instant = false) => {
      const root = track.current
      if (!root) return
      const state = useReader.getState()
      const { open } = state
      if (!open) return
      const index = book.indexOf(open.id)
      const line = elementBounds(sentenceOf(root, index, runs))
      if (!line) return
      const area = readingArea(root)
      // 一句比眼前还高时，按轻点记下的锚点词（或选中词）定位，保证原文里这个词不被底部面板挡住
      const word = elementBounds(wordOf(root, index, anchorWord(state), runs))
      let d = revealOffset(area, line, word)
      // 竖屏在书的开头看详解时，把扉页间距和已隐藏的入门提示滚出书眉。正文中段只移动被面板挡住的部分。
      if (plate && !layout.side) {
        const first = root.querySelector('article > [data-run] > :not(.lead, aside)')
        if (first?.matches('[data-paragraph]')) d = Math.max(d, first.getBoundingClientRect().top - area.top - 12)
      }
      if (Math.abs(d) > 2) {
        if (instant) {
          auto.current = Date.now()
          gliding.current = null
          root.scrollTop += d
        } else glide(d, () => reveal(false))
      }
    },
    [track, book, glide, plate, layout.side, runs],
  )

  /** 现在的版面是按多宽的窗口排的 */
  const width = useRef(innerWidth)
  const measure = useCallback(() => {
    const root = track.current
    if (!root) return
    const bucket = Math.floor(root.scrollTop / VIEW_BUCKET)
    const atTop = root.scrollTop < innerHeight * 0.6
    setView((v) => (v.offset === bucket && v.atTop === atTop ? v : { offset: bucket, atTop }))
  }, [track])

  const sounding = usePlayer((s) => s.playing)
  useEffect(() => {
    if (sounding) setCalm(false)
  }, [sounding])
  // 电脑上不用先点一下正文，方向键就能滚
  useEffect(() => {
    if (active && document.activeElement === document.body) track.current?.focus({ preventScroll: true })
  }, [active, track])
  useEffect(() => {
    const root = track.current
    if (!root || !active) return
    let frame = 0
    let last = root.scrollTop
    const scrolled = () => {
      if (gliding.current) wait()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const y = root.scrollTop
        const resizing = innerWidth !== width.current
        if (Math.abs(y - last) > 6) {
          // 转了屏幕、还没有重新排版时，浏览器会自己挪一下，不是用户滚走的
          const mine = gliding.current !== null || Date.now() - auto.current < 900 || resizing
          const s = useReader.getState()
          if (!mine) {
            reader.move()
            reader.leave()
            home.current = null
            if (s.open && !s.pop && !s.noting && root.closest('[data-reader-stage]')?.querySelector('[data-analysis-sheet]')) {
              const line = sentenceOf(root, book.indexOf(s.open.id), runs)
              if (line && !intersects(readingArea(root), line.getBoundingClientRect())) reader.close()
            }
            // 正在读的时候要能随时停，不收
            setCalm(y > last && y > 80 && !player.getState().playing)
          }
          // 在设置里换了字号，画面会自己挪一下，设置还开着
          if (!mine && s.pop !== 'find' && s.pop !== 'sound') reader.quiet()
          last = y
        }
        measure()
        if (!ready || resizing) return
        const { index, picture } = remember() ?? { index: -1, picture: null }
        // 正在跟读、换章、或自动滑向搜索目标时不覆盖目标位置。
        const state = useReader.getState()
        if (!layout.paged && !player.getState().playing && !state.edge && !(gliding.current && state.anchor)) {
          if (index >= 0) reader.place(book.ids[index] ?? null)
          else if (picture) reader.place(state.at, picture)
          else if (plate && root.scrollTop < innerHeight * 0.6) reader.place(null)
        }
        if (!gliding.current && !state.edge) syncScroll(y, root.clientHeight)
      })
    }
    measure()
    // 用户一动手，就不再自己对位置
    const taken = () => {
      // 点下时页面可能刚滚到这里，上一帧排队的滚动不能关掉随后打开的菜单。
      last = root.scrollTop
      gliding.current = null
      auto.current = 0
    }
    root.addEventListener('scroll', scrolled, { passive: true })
    for (const type of ['pointerdown', 'wheel'] as const) root.addEventListener(type, taken, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer.current)
      gliding.current = null
      root.removeEventListener('scroll', scrolled)
      for (const type of ['pointerdown', 'wheel'] as const) root.removeEventListener(type, taken)
    }
  }, [track, active, ready, book, layout.paged, plate, remember, wait, measure, runs, syncScroll])

  // biome-ignore lint/correctness/useExhaustiveDependencies: 按新的宽度排好了
  useLayoutEffect(() => {
    width.current = innerWidth
  }, [layout])
  const placed = useRef<ReaderLayout | null>(null)
  const shownChapter = useRef(chapter.id)
  const shown = useRef<string | null>(null)
  const shownTurn = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 排版变了才重新找位置
  useLayoutEffect(() => {
    const root = track.current
    if (!root || !active) {
      placed.current = null
      return
    }
    root.style.transform = ''
    const { at: place, open: opened, edge, picture } = useReader.getState()
    const at = book.indexOf(place)
    const turned = shownChapter.current !== chapter.id || edge !== null
    if (turned) {
      if (!chapter.blocks) return
      shownChapter.current = chapter.id
      gliding.current = null
      anchor.current = null
      placed.current = layout
      if (at >= 0) jump(at)
      else {
        auto.current = Date.now()
        root.scrollTop = edge === 'end' ? root.scrollHeight : 0
      }
      const now = remember()
      if (edge) reader.place(book.ids[now?.index ?? -1] ?? null, now?.picture)
      return
    }
    // 字体装好了、换了字号、拖了解析的宽度、改了一句、窗口补/回收了上方块：眼前的那一句留在原处
    const kept = placed.current?.side === layout.side ? anchor.current : null
    if (kept && gliding.current && placed.current === layout) {
      gliding.current.late = true
      return
    }
    placed.current = layout
    const target = opened ? book.indexOf(opened.id) : at
    const top = kept ? topOfAnchor(kept) : undefined
    const art = picture && !opened ? firstRect(pictureOf(root, picture)) : undefined
    if (kept && top !== undefined) {
      // 停在书的最开头、什么都没点开时，就一直停在最开头
      // 没差就不去碰它，不然手指甩出去的滚动会停住
      if ((root.scrollTop > 0 || !!opened) && Math.abs(top - kept.top) > 0.5) {
        auto.current = Date.now()
        root.scrollTop += top - kept.top
      }
    } else if (art) {
      auto.current = Date.now()
      root.scrollTop += art.top - readingArea(root).top - 8
    } else if (target >= 0) jump(target)
    if (opened && shown.current === opened.id) reveal(true)
    remember()
  }, [layout, active, chapter.id, chapter.blocks, version])

  // 在原句处展开时，点的那个词留在手指下面，不会跳走
  const open = useReader((s) => s.open)
  const openTurn = useReader((s) => s.openTurn)
  useLayoutEffect(
    () =>
      useReader.subscribe((s, old) => {
        const root = track.current
        if (!root || (s.open === old.open && s.openTurn === old.openTurn)) return
        // 一点开、一出声，书眉和播放条就一起回来
        if (s.open) setCalm(false)
        const spot = s.open ?? old.open
        const index = book.indexOf(spot?.id)
        const el = (s.open ? wordOf(root, index, anchorWord(s), runs) : null) ?? sentenceOf(root, index, runs)
        const top = firstRect(el)?.top
        held.current = onScreen(top) ? top : undefined
        if (!s.open || s.open.id === old.open?.id) return
        const line = firstRect(sentenceOf(root, index, runs))?.top
        home.current = onScreen(line) ? { id: s.open.id, top: line } : null
      }),
    [track, book, runs],
  )
  useLayoutEffect(() => {
    const root = track.current
    const y = held.current
    const was = shown.current
    const prevTurn = shownTurn.current
    held.current = undefined
    shown.current = open?.id ?? null
    shownTurn.current = openTurn
    if (!root || !active) return
    if ((open?.id ?? null) === was) {
      if (open && openTurn !== prevTurn) reveal()
      return
    }
    if (open) {
      const index = book.indexOf(open.id)
      const top = firstRect(wordOf(root, index, anchorWord(useReader.getState()), runs) ?? sentenceOf(root, index, runs))?.top
      if (y !== undefined && top !== undefined) {
        // 自己对位置，不算用户在滚，书眉和播放条不收
        auto.current = Date.now()
        root.scrollTop += top - y
      }
      reveal()
    } else if (was) {
      const current = anchor.current
      if (current && !('id' in current && current.id === was) && y === undefined) {
        const hereTop = topOfAnchor(current)
        if (hereTop !== undefined) {
          auto.current = Date.now()
          root.scrollTop += hereTop - current.top
        }
      }
      const top = firstRect(sentenceOf(root, book.indexOf(was), runs))?.top
      const back = home.current?.id === was ? home.current.top : y
      home.current = null
      if (top !== undefined && y !== undefined && back !== undefined) {
        auto.current = Date.now()
        gliding.current = null
        root.scrollTop += top - back
        // 从刚才的高度滑回点开之前的地方
        const text = root.querySelector<HTMLElement>('article')
        if (text && Math.abs(back - y) > 1 && !prefersReducedMotion())
          void attempt(() => text.animate([{ translate: `0 ${y - back}px` }, { translate: '0 0' }], { duration: 220, easing: motion.page }).finished, { area: 'reader', level: 'warning', code: 'app.transition', recovering: true }).then((result) => {
            if (result.ok) remember()
          })
      }
    }
    remember()
  }, [open, openTurn, active, track, book, reveal, remember, topOfAnchor, runs])
  // 位置都定好以后再量，不然书眉会先按扉页的样子闪一下
  // biome-ignore lint/correctness/useExhaustiveDependencies: 排版和解析变了，位置就变了
  useLayoutEffect(() => {
    if (active) measure()
  }, [active, measure, layout, open, chapter.blocks])

  return {
    ...view,
    calm: active && calm,
    wake: () => setCalm(false),
    reveal,
    turn(delta) {
      const root = track.current
      if (!root) return
      reader.move()
      reader.leave()
      // 前后还有没补上的，就还没有到头
      const end = delta < 0 ? root.scrollTop < 2 && flow.from === 0 : root.scrollTop > root.scrollHeight - root.clientHeight - 2 && flow.to >= flow.runs.length
      const other = delta < 0 ? previous : next
      if (end && other) reader.turnTo(other.id, delta < 0 ? 'end' : 'start')
      else glide(delta * innerHeight * 0.8)
    },
    show(index) {
      flow.need(index)
      const root = track.current
      if (root && book.indexOf(useReader.getState().open?.id) === index) return reveal()
      const el = root && sentenceOf(root, index, runs)
      const top = firstRect(el)?.top
      const bottom = lastRect(el)?.bottom
      if (!root) return
      const area = readingArea(root)
      if (top === undefined || bottom === undefined || top < area.top + 8 || bottom > area.bottom - 8) jump(index, true)
    },
    visible: () => Math.max(chapter.from, here()),
    inView(index) {
      const root = track.current
      const el = root && sentenceOf(root, index, runs)
      return !!root && !!el && intersects(readingArea(root), el.getBoundingClientRect())
    },
    passed(index) {
      const root = track.current
      const el = root && sentenceOf(root, index, runs)
      return !!root && !!el && el.getBoundingClientRect().bottom <= readingArea(root).bottom
    },
  }
}
