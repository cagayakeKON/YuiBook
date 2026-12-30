import { lengthOf } from '../epub/chapters.ts'
import { ImportProblem, type Manuscript } from '../types.ts'
import { chaptersOf } from './chapters.ts'
import { columnsOf, gutterOf, type Sheet, sheetOf, spent } from './layout.ts'
import { dropMargins } from './margins.ts'
import { paragraphsOf } from './paragraphs.ts'
import { directionOf, flat } from './pieces.ts'
import type { PdfOptions, PdfReport, PdfSource } from './types.ts'

/** 很多页都在同一个地方分栏。只剩一两行的最后一页也照着分 */
function commonGutter(sheets: Sheet[]): number | null {
  const found = sheets.flatMap((s) => {
    const at = gutterOf(
      s.rows.map((row) => ({ row, runs: row.runs })),
      s.body,
    )
    return at === null ? [] : [{ at, body: s.body }]
  })
  let best: number[] = []
  for (const { at, body } of found) {
    const near = found.filter((o) => Math.abs(o.at - at) <= body).map((o) => o.at)
    if (near.length > best.length) best = near
  }
  return best.length >= 3 && best.length >= sheets.length * 0.3 ? best.reduce((a, b) => a + b, 0) / best.length : null
}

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
  const gutters = new Map([true, false].map((vertical) => [vertical, commonGutter(sheets.filter((s) => s.vertical === vertical))]))
  const columns = sheets.flatMap((s) => columnsOf(s, gutters.get(s.vertical) ?? null, used))
  const { blocks, places } = paragraphsOf(columns, options.reflow, used)
  if (!blocks.some((b) => b.type === 'text')) throw new ImportProblem('empty')
  const { chapters, outline } = chaptersOf(blocks, places, source.bookmarks)
  const letters = pages.reduce((n, p) => n + p.letters, 0) - used.ruby.letters
  const book: Manuscript = {
    format: 'pdf',
    title: source.title,
    authors: source.authors,
    language: source.language,
    cover: null,
    chapters,
    images: [],
    outline,
    tally: { characters: { source: letters, read: lengthOf(chapters.flatMap((c) => c.blocks)) + removed.letters + used.letters }, ruby: { source: used.ruby.source, read: used.ruby.read }, images: { source: 0, read: 0 } },
  }
  const list = (test: (p: PdfSource['pages'][number]) => boolean) => pages.flatMap((p, i) => (test(p) ? [i + 1] : []))
  const turned = sheets.flatMap((s) => (s.vertical === most ? [] : [s.page + 1]))
  const report: PdfReport = {
    pages: pages.length,
    options,
    direction: most ? 'vertical' : 'horizontal',
    removed: removed.places,
    // 竖排书的版权页、目录常是横排，只有几页不用提醒
    mixed: turned.length >= Math.max(3, pages.length * 0.1) ? turned : [],
    blank: list((p) => !p.failed && p.letters === 0),
    garbled: list((p) => p.letters >= 10 && p.unknown + p.foreign > p.letters * 0.2),
    failed: list((p) => p.failed === true),
  }
  return { book, report }
}
