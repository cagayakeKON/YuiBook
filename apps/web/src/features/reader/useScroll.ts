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

/** 只收集与当前可视阅读区纵向相交的 1–2 个块里的句子，使滚动扫描成本与整章长度解耦。那里还没有画出来，就一句也没有 */
function visibleScrollSentences(root: HTMLElement, area: Bounds, flow: Runs): HTMLElement[] {
  const known = flow.runsIn(area.top + root.scrollTop, area.bottom + root.scrollTop)
  if (known) return known.flatMap(allSentences)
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
type Place = { id: string } | { block: string }
/** 眼前的那一句，或者那张图，和它的高度。y 是那时滚到了哪里 */
type Anchor = { el: HTMLElement; top: number; y: number } & Place

interface Input {
  track: RefObject<HTMLDivElement | null>
  book: Book
  chapter: Chapter
  previous: Chapter | undefined
  next: Chapter | undefined
  /** 这一章的前面放着扉页 */
  plate: boolean
  layout: ReaderLayout
  /** 滚出原句时是否收起底部解析 */
  closeOnMove: boolean
  annotation: boolean
  /** 正在往下滚。翻页时用不着 */
  active: boolean
  /** 字体变了就换一个值，要重新量 */
  version: string
  /** 画好了哪几份 */
  flow: Runs
}
/** 正文上下滚动。往下滚时书眉和播放条收起来，往上滚一点就回来 */
export function useScroll({ track, book, chapter, previous, next, plate, layout, closeOnMove, annotation, active, version, flow }: Input): Position & { offset: number; atTop: boolean; calm: boolean; wake(): void; reveal(instant?: boolean): void } {
  const [view, setView] = useState({ offset: 0, atTop: true })
  const [calm, setCalm] = useState(false)
  const ready = chapter.blocks !== null
  const { runs, syncScroll, shifted, resized } = flow
  /** 上次自己滚动的时间。自己滚的不算用户在读，书眉不收 */
  const auto = useRef(0)
  const shownChapter = useRef(chapter.id)
  /** 上一次看的时候滚到了哪里 */
  const rolled = useRef(0)
  /** 开合解析之前，点的那个词在屏幕上的高度 */
  const held = useRef<number | undefined>(undefined)
  /** 点开一句之前，那一句在屏幕上的高度。收起来时回到这里；用户自己滚过就不算了 */
  const home = useRef<{ id: string; top: number } | null>(null)
  /** 眼前的那一句或那张图。字体后来才装好、或上方补/回收块时，靠它把画面留在原处 */
  const anchor = useRef<Anchor | null>(null)

  /** 无论解释是否打开，始终用原句定位。 */
  const topOf = useCallback(
    (index: number) => {
      const root = track.current
      return root ? firstRect(sentenceOf(root, index, runs))?.top : undefined
    },
    [track, runs],
  )
  /** 重新画过以后，记着的那一处现在是哪个元素 */
  const elementOf = useCallback(
    (place: Place): HTMLElement | null => {
      const root = track.current
      if (!root) return null
      return 'id' in place ? sentenceOf(root, book.indexOf(place.id), runs) : pictureOf(root, place.block)
    },
    [track, book, runs],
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
  const latest = useRef(flow)
  latest.current = flow
  /** 眼前读到第几句。-1 是还在扉页，或者只看得见图、空着的地方 */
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
    const sentences = visibleScrollSentences(root, area, latest.current)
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
    const root = track.current
    if (!root) return
    const now = standing()
    const id = book.ids[now.index]
    const place = id ? { id } : now.picture ? { block: now.picture } : null
    const el = place && elementOf(place)
    const top = firstRect(el)?.top
    // 眼前是还没画出来的地方：留着上一次可信的位置
    if (place && el && top !== undefined) anchor.current = { ...place, el, top, y: root.scrollTop }
    else if (now.index >= 0 || root.scrollTop < innerHeight * 0.6) anchor.current = null
    return now
  }, [track, book, elementOf, standing])
  /**
   * 上面的正文变高变矮了（刚画出来的一份和估的不一样高、字体和图到了）：眼前的那一句、那张图留在原处。
   * 同一批里变了几份，只挪一次。scrolled 是这一帧人又滚了，滚的那一段不算。下面变的不会让它动。
   */
  const settle = useCallback(
    (scrolled: boolean) => {
      const root = track.current
      const kept = anchor.current
      if (!root || !kept?.el.isConnected || shownChapter.current !== chapter.id) return
      const top = firstRect(kept.el)?.top
      const y = root.scrollTop
      if (top === undefined) return
      const by = top - kept.top + (scrolled ? y - kept.y : 0)
      // 停在书的最开头、什么都没点开时，就一直停在最开头
      if (Math.abs(by) <= 0.5 || (y <= 0 && !useReader.getState().open)) return
      if (gliding.current) {
        gliding.current.late = true
        return
      }
      root.scrollTop += by
      const moved = root.scrollTop - y
      // 这一段不是人滚的：书眉不收，也不算滚的方向和快慢
      rolled.current += moved
      shifted(moved)
      anchor.current = { ...kept, top: top - moved, y: root.scrollTop }
    },
    [track, chapter.id, shifted],
  )
  useLayoutEffect(() => {
    if (!active) return
    resized.current = () => settle(false)
    return () => {
      resized.current = null
    }
  }, [active, resized, settle])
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
    rolled.current = root.scrollTop
    const scrolled = () => {
      if (gliding.current) wait()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // 上一帧以后刚补了一份、还没有对过位置的，先对好，不然会当成是人滚的
        if (ready && innerWidth === width.current) settle(true)
        const y = root.scrollTop
        const last = rolled.current
        const resizing = innerWidth !== width.current
        if (Math.abs(y - last) > 6) {
          // 转了屏幕、还没有重新排版时，浏览器会自己挪一下，不是用户滚走的
          const mine = gliding.current !== null || Date.now() - auto.current < 900 || resizing
          const s = useReader.getState()
          if (!mine) {
            reader.move()
            reader.leave()
            home.current = null
            if (closeOnMove && s.open && !s.pop && !s.noting) {
              const line = sentenceOf(root, book.indexOf(s.open.id), runs)
              if (annotation || (line && !intersects(readingArea(root), line.getBoundingClientRect()))) reader.close()
            }
            // 正在读的时候要能随时停，不收
            setCalm(y > last && y > 80 && !player.getState().playing)
          }
          // 在设置里换了字号，画面会自己挪一下，设置还开着
          if (!mine && !s.selection?.tapped && s.pop !== 'find' && s.pop !== 'sound') reader.quiet()
          rolled.current = y
        }
        measure()
        if (!ready || resizing) return
        const state = useReader.getState()
        // 先补上眼前缺的，再看读到了哪一句
        if (!state.edge) syncScroll(y, root.clientHeight, gliding.current !== null)
        const { index, picture } = remember() ?? { index: -1, picture: null }
        // 正在跟读、换章、或自动滑向搜索目标时不覆盖目标位置。
        if (!layout.paged && !player.getState().playing && !state.edge && !(gliding.current && state.anchor)) {
          if (index >= 0) reader.place(book.ids[index] ?? null)
          else if (picture) reader.place(state.at, picture)
          else if (plate && root.scrollTop < innerHeight * 0.6) reader.place(null)
        }
      })
    }
    measure()
    // 用户一动手，就不再自己对位置
    const taken = (e: Event) => {
      // 点下时页面可能刚滚到这里，上一帧排队的滚动不能关掉随后打开的菜单。自己刚挪过的那一段也不算人滚的。
      // 别的时候滚轮不能这样记：浏览器常常先滚好、再告诉这里，每次都记就永远看不出人滚过（2026-12-26）
      if (e.type === 'pointerdown' || gliding.current || Date.now() - auto.current < 900) rolled.current = root.scrollTop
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
  }, [track, active, ready, book, layout.paged, closeOnMove, annotation, plate, remember, wait, measure, runs, settle, syncScroll])

  // biome-ignore lint/correctness/useExhaustiveDependencies: 按新的宽度排好了
  useLayoutEffect(() => {
    width.current = innerWidth
  }, [layout])
  const placed = useRef<ReaderLayout | null>(null)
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
    const { at: place, open, anchor: spot, edge, picture } = useReader.getState()
    // 用户滚走以后，补字、重排仍跟着眼前的正文，不把它拉回解析的原句。
    const opened = spot || layout.side || closeOnMove ? open : null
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
    // 字体装好了、换了字号、拖了解析的宽度、改了一句：眼前的那一句留在原处。补上、收走上面几份的由 settle 管
    const kept = placed.current?.side === layout.side ? anchor.current : null
    if (kept && gliding.current && placed.current === layout) {
      gliding.current.late = true
      return
    }
    placed.current = layout
    const target = opened ? book.indexOf(opened.id) : at
    const top = kept ? firstRect(elementOf(kept))?.top : undefined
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
        const hereTop = firstRect(elementOf(current))?.top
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
        // 从刚才的高度滑回点开之前的地方。扉页的图和正文一起走，字不会压到图上
        if (Math.abs(back - y) > 1 && !prefersReducedMotion())
          void attempt(() => Promise.all([...root.children].map((el) => el.animate([{ translate: `0 ${y - back}px` }, { translate: '0 0' }], { duration: 220, easing: motion.page }).finished)), { area: 'reader', level: 'warning', code: 'app.transition', recovering: true }).then((result) => {
            if (result.ok) remember()
          })
      }
    }
    remember()
  }, [open, openTurn, active, track, book, reveal, remember, elementOf, runs])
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
    turn(delta, style) {
      const root = track.current
      if (!root) return
      reader.move()
      reader.leave()
      // 前后还有没补上的，就还没有到头
      const end = delta < 0 ? root.scrollTop < 2 && flow.from === 0 : root.scrollTop > root.scrollHeight - root.clientHeight - 2 && flow.to >= flow.runs.length
      const other = delta < 0 ? previous : next
      if (end && other) reader.turnTo(other.id, delta < 0 ? 'end' : 'start')
      else if (style === 'instant') {
        // 按键直接到位，也取消上一段平滑滚动排队的二次定位。
        auto.current = Date.now()
        gliding.current = null
        clearTimeout(timer.current)
        root.scrollBy({ top: delta * root.clientHeight * 0.8, behavior: 'instant' })
      } else glide(delta * root.clientHeight * 0.8)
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
    visible() {
      const index = here()
      if (index >= 0) return index
      // 眼前没有字（整页的图、还没画出来的地方）：按上一次读到的算，不当成回到了这一章的开头
      const at = book.indexOf(useReader.getState().at)
      return at >= chapter.from && at < chapter.from + chapter.count ? at : chapter.from
    },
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
