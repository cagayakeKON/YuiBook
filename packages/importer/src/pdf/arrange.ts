import { lengthOf } from '../epub/chapters.ts'
import { type BookImage, ImportProblem, type Manuscript } from '../types.ts'
import { chaptersOf } from './chapters.ts'
import { columnsOf, ownGutter, sheetOf, spent } from './layout.ts'
import { dropMargins } from './margins.ts'
import { paragraphsOf } from './paragraphs.ts'
import { directionOf, flat } from './pieces.ts'
import type { PdfOptions, PdfPage, PdfPicture, PdfReport, PdfSource } from './types.ts'

/** 很多页都在同一个地方分栏。只剩一两行的最后一页也照着分 */
function commonGutter(found: { at: number; body: number }[], pages: number): number | null {
  const sorted = Float64Array.from(found, (f) => f.at).sort()
  /** 排好序的位置里，有几个比 limit 小（或者一样大） */
  const below = (limit: number, same: boolean) => {
    let [low, high] = [0, sorted.length]
    while (low < high) {
      const half = (low + high) >> 1
      const v = sorted[half] ?? 0
      if (v < limit || (same && v === limit)) low = half + 1
      else high = half
    }
    return low
  }
  let best: { at: number; body: number } | undefined
  let most = 0
  for (const f of found) {
    const count = below(f.at + f.body, true) - below(f.at - f.body, false)
    if (count > most) [best, most] = [f, count]
  }
  if (!best || most < 3 || most < pages * 0.3) return null
  const { at, body } = best
  const near = found.filter((o) => Math.abs(o.at - at) <= body)
  return near.reduce((sum, o) => sum + o.at, 0) / near.length
}

/** 这一页不少字认不出来，或者对应关系像是错的 */
const garbled = (p: PdfPage) => p.letters >= 10 && p.unknown + p.foreign > p.letters * 0.2

/** 单独写在外面：图要等很久才画，不能连带把全书的位置也留在内存里 */
const imageOf = (draw: NonNullable<PdfSource['draw']>, picture: PdfPicture, page: number): BookImage => ({ file: picture.file, type: 'image/jpeg', width: picture.width, height: picture.height, read: () => draw(picture, page) })

/** 斜着印的同一句话出现在好几页上，是水印 */
function watermarks(source: PdfSource): { places: number; letters: number } {
  const seen = new Map<string, number>()
  for (const p of source.pages) for (const text of new Set(p.tilted)) seen.set(text, (seen.get(text) ?? 0) + 1)
  const repeated = source.pages.flatMap((p) => p.tilted.filter((text) => (seen.get(text) ?? 0) >= Math.min(3, Math.max(2, source.pages.length))))
  return { places: repeated.length, letters: repeated.reduce((n, text) => n + flat(text).length, 0) }
}

/** 排成书稿。同样的文件和选项，每次得到的一模一样 */
export function arrange(source: PdfSource, options: PdfOptions): { book: Manuscript; report: PdfReport } {
  const { pages } = source
  const votes = pages.map(directionOf)
  const most = options.direction === 'auto' ? votes.reduce((a, b) => a + b, 0) > 0 : options.direction === 'vertical'
  const forced = options.direction !== 'auto'
  const used = spent()
  const sheets = pages.map((page, i) => {
    const vote = votes[i] ?? 0
    // 只有几个字的页看不准，跟着大部分页走
    return sheetOf(page, i, forced || Math.abs(vote) < 20 ? most : vote > 0, forced, used)
  })
  const removed = watermarks(source)
  if (options.margins) {
    const { places, letters } = dropMargins(sheets)
    removed.places += places
    removed.letters += letters
  }
  const own = sheets.map(ownGutter)
  const gutters = new Map(
    [true, false].map((vertical) => {
      const same = sheets.flatMap((s, i) => (s.vertical === vertical ? [{ at: own[i] ?? null, body: s.body }] : []))
      return [
        vertical,
        commonGutter(
          same.filter((s): s is { at: number; body: number } => s.at !== null),
          same.length,
        ),
      ]
    }),
  )
  const columns = sheets.flatMap((s, i) => columnsOf(s, own[i] ?? null, gutters.get(s.vertical) ?? null, used))
  const torn = new Set(pages.flatMap((p, i) => (garbled(p) ? [i] : [])))
  const { blocks, places } = paragraphsOf(columns, options.reflow, used, torn)
  if (!blocks.some((b) => b.type === 'text')) throw new ImportProblem('empty')
  const { draw } = source
  // 设备画不了图时，留一个空位，后面的字不会接错
  if (!draw) for (const b of blocks) if (b.type === 'image') b.file = ''
  const { chapters, outline } = chaptersOf(blocks, places, source.bookmarks)
  const letters = pages.reduce((n, p) => n + p.letters, 0) - used.ruby.letters
  const shown = pages.flatMap((p, page) => (p.pictures ?? []).map((picture) => ({ picture, page })))
  const images = shown.flatMap(({ picture, page }): BookImage[] => (picture.file && draw ? [imageOf(draw, picture, page)] : []))
  const book: Manuscript = {
    format: 'pdf',
    title: source.title,
    authors: source.authors,
    language: source.language,
    cover: null,
    chapters,
    images,
    outline,
    tally: { characters: { source: letters, read: lengthOf(chapters.flatMap((c) => c.blocks)) + removed.letters + used.letters }, ruby: { source: used.ruby.source, read: used.ruby.read }, images: { source: shown.length, read: images.length } },
  }
  const list = (test: (p: PdfPage) => boolean) => pages.flatMap((p, i) => (test(p) ? [i + 1] : []))
  const turned = sheets.flatMap((s) => (s.vertical === most ? [] : [s.page + 1]))
  const report: PdfReport = {
    pages: pages.length,
    options,
    direction: most ? 'vertical' : 'horizontal',
    removed: removed.places,
    // 竖排书的版权页、目录常是横排，只有几页不用提醒
    mixed: turned.length >= Math.max(3, pages.length * 0.1) ? turned : [],
    sparse: pages.length >= 3 && pages.reduce((n, p) => n + p.letters, 0) < pages.length * 10,
    blank: list((p) => !p.failed && p.letters === 0 && !p.pictures?.length),
    pictured: list((p) => p.letters === 0 && !!p.pictures?.some((it) => it.whole)),
    garbled: list(garbled),
    failed: list((p) => p.failed === true),
  }
  return { book, report }
}
