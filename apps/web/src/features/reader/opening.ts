import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Chapter, type ChapterBlock, type LastPage, lastPageOf } from '../../data/index.ts'
import type { ReaderLayout } from '../../engine/layout.ts'
import { useMoving } from '../../navigation.ts'
import { firstRect, indexIn } from './dom.ts'
import { imageOf, measureImage } from './images.ts'
import { blockOf, reach, sizeOf } from './near.ts'

/**
 * 打开书的动画里只画眼前的几段。一章有几千个词，画完、排完要半秒多，放在动画里就会卡住。
 * 画出来的这一部分，位置和整章排好以后一样，所以动画完了补上其余的，眼前的字不会动。
 */
export interface Slice {
  /** 画第几块到第几块（不含） */
  from: number
  to: number
  /** 前面没有画的有几页 */
  skipped: number
  /** 第一块从哪一栏、多高的地方开始。null 是从这一章的开头画起 */
  start: { column: number; top: number } | null
  /** 这一章一共几页。还不知道就是 null */
  pages: number | null
  /** 不知道这一页从哪里开始，先空着 */
  blank: boolean
}
const FROM_START = { skipped: 0, start: null, pages: null, blank: false } as const
/** 离章首这么近，就从章首画起，不用知道上次的那一页 */
const CLOSE = 1500

const charsOf = (blocks: readonly ChapterBlock[]): number => blocks.reduce((n, b) => n + sizeOf(b), 0)
/** 排版和正文的样子。一样的话，每一页也一样。style 是字体、注音这些设置 */
export const lookOf = (layout: ReaderLayout, style: string, blocks: readonly ChapterBlock[]): string => [layout.width, layout.height, layout.top, layout.pad, layout.fontSize, layout.lineHeight, layout.two ? 2 : 1, style, blocks.length, charsOf(blocks)].join('/')

/** 只画哪一部分。整章都要画时是 null。at 是停在全书的第几句，还在扉页时小于 0 */
export function sliceAt({ chapter, blocks, at, paged, look, last }: { chapter: string; blocks: readonly ChapterBlock[]; at: number; paged: boolean; look: string; last: LastPage | null }): Slice | null {
  const whole = (s: Slice) => (s.from === 0 && s.to >= blocks.length ? null : s)
  const block = Math.max(0, blockOf(blocks, at))
  const spot = { chapter, from: block, to: block + 1 }
  if (!paged) return whole({ ...FROM_START, ...reach(blocks, spot) })
  if (last && last.chapter === chapter && last.look === look && at >= last.first && at <= last.last) return whole({ from: last.from, to: last.to, skipped: last.page, start: last.from || last.page ? { column: last.column, top: last.top } : null, pages: last.pages, blank: false })
  if (charsOf(blocks.slice(0, block)) <= CLOSE) return whole({ ...FROM_START, from: 0, to: reach(blocks, spot, 0).to })
  return { ...FROM_START, from: 0, to: 0, skipped: 1, blank: true }
}

/** 眼前这一页上有哪几块，第一块从哪里开始。整章都画好了才量得出来 */
export function pageSeen(track: HTMLElement, { page, pages, layout }: { page: number; pages: number; layout: ReaderLayout }): Omit<LastPage, 'look' | 'chapter'> | null {
  const article = track.querySelector('article')
  if (!article) return null
  const left = track.getBoundingClientRect().left
  const top = article.getBoundingClientRect().top
  const placeOf = (el: Element) => {
    const r = firstRect(el)
    if (!r) return null
    const x = r.left - left + 4
    const at = Math.floor(x / layout.width)
    return { page: at, column: layout.two && x - at * layout.width > layout.width / 2 ? 1 : 0, top: r.top - top }
  }
  // 下标要与 chapter.blocks 一致。提示也占行，但不是书里的段落。
  const all = [...article.children].filter((e) => !e.matches('.lead, .turn, aside, [data-end]'))
  const mine = [...article.querySelectorAll('[data-sentence]')].filter((e) => placeOf(e)?.page === page) as HTMLElement[]
  const [first, last] = [indexIn(mine[0]), indexIn(mine.at(-1))]
  if (first < 0) return null
  const after = all.findIndex((e) => (placeOf(e)?.page ?? 0) > page)
  const to = after < 0 ? all.length : after
  // 从上一页的一段画起，让它自己跨过分页。正好在一栏顶上开头的段落不能当第一块：
  // iPad 的内核会把一栏里带注音的第一行往下推一点，单独画时没有这一推。上面有空的也不行，那段空会不一样
  let from = to - 1
  for (; from > 0; from--) {
    const el = all[from] as HTMLElement
    const p = placeOf(el)
    if (p && p.page < page && p.top > layout.fontSize && el.matches('[data-paragraph]') && Number.parseFloat(getComputedStyle(el).marginTop) === 0) break
  }
  const start = from > 0 ? placeOf(all[from] as Element) : null
  return { first, last, from: Math.max(0, from), to, page: start?.page ?? 0, column: start?.column ?? 0, top: start?.top ?? 0, pages }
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
/** 图和字体备不齐，最多等这么久 */
const PATIENCE = 1500

/** 整章还没有画时是要画的那一部分，画好了是 null */
export function useOpening({ track, book, chapter, at, paged, layout, style }: { track: RefObject<HTMLElement | null>; book: string; chapter: Chapter; at(): number; paged: boolean; layout: ReaderLayout; style: string }): Slice | null {
  const moving = useMoving()
  const { id, blocks } = chapter
  // 只管打开的这一次。离开时也有动画，那时画面已经不用动了
  const [opening, setOpening] = useState(moving)
  // 图和字体备好了再画整章：晚来一张图、一批字体，整章就要重排一次
  const [prepared, setPrepared] = useState(false)
  const first = useRef({ id, layout }).current
  if (opening && !moving && (prepared || !blocks || first.id !== id || first.layout !== layout)) setOpening(false)
  const waiting = opening && !moving
  useEffect(() => {
    const article = track.current?.querySelector('article')
    if (!waiting || !blocks || !article) return
    let live = true
    // 有一样没有拿到，也照样画
    const ready = Promise.allSettled([loadFonts(article, blocks), loadImages(book, blocks)])
    void Promise.race([ready, new Promise((done) => setTimeout(done, PATIENCE))]).then(() => live && setPrepared(true))
    return () => {
      live = false
    }
  }, [track, waiting, book, blocks])
  const where = useRef(at)
  where.current = at
  const slice = useMemo(() => (opening && blocks ? sliceAt({ chapter: id, blocks, at: where.current(), paged, look: lookOf(layout, style, blocks), last: lastPageOf(book) }) : null), [opening, book, id, blocks, paged, layout, style])
  // 先空着的，补上时淡进来
  const blank = useRef(false)
  useLayoutEffect(() => {
    if (!slice && blank.current) track.current?.querySelector('article')?.animate([{ opacity: 0 }, { opacity: 1 }], 200)
    blank.current = slice?.blank ?? false
  }, [track, slice])
  return slice
}
