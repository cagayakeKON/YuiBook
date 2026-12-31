import { type Cut, classify, finish, lengthOf, looksLikeTitle, mergeParts, reliable, type Section, slice } from '../epub/chapters.ts'
import type { Block, Chapter, Manuscript } from '../types.ts'
import { pageNumber } from './margins.ts'
import { LEADER, type Place } from './paragraphs.ts'
import { flat } from './pieces.ts'
import type { Bookmark } from './types.ts'

type Mark = Pick<Cut, 'block' | 'title' | 'depth'>
/** 找不到章的长书，大约多少字切一份 */
const CHUNK = 15_000

/** 文件自带的目录。有的软件把每一页、每个文件写成一条，那不是目录 */
function bookmarkCuts(bookmarks: Bookmark[], blocks: Block[], places: Place[]): Mark[] {
  const labels = bookmarks.filter((b) => !b.title || /^(?:p(?:age|\.)?\s*)?[\divxlc]+$|\.(?:pdf|docx?|indd|html?|tiff?|jpe?g|png)$/i.test(b.title)).length
  if (labels > bookmarks.length / 2) return []
  // 只有一条在最外面时，那是书名，下一层才是章
  const top = [1, 2, 3].find((depth) => bookmarks.filter((b) => b.depth <= depth).length >= 2) ?? 1
  /** 每一页从第几块开始。块按页排好了，空的页算到后面有东西的那一页 */
  const starts: number[] = []
  places.forEach((p, i) => {
    while (starts.length <= p.page) starts.push(i)
  })
  return bookmarks.flatMap(({ title, depth, page, y }) => {
    if (depth > top + 1) return []
    const start = starts[page]
    if (start === undefined) return []
    const name = flat(title)
    let at = start
    // 目录写的位置常差一两行，这一页里有同样的字就认那一行
    let found = -1
    for (let i = start; found < 0 && places[i]?.page === page; i++) {
      const b = blocks[i]
      const text = b?.type === 'text' ? flat(b.text) : ''
      if (text.length > 1 && (name === text || name.startsWith(text) || (text.startsWith(name) && text.length < name.length + 12))) found = i
    }
    if (found >= 0) at = found
    else if (y !== null) {
      while (places[at + 1]?.page === page && (places[at]?.y ?? 0) < y - (places[at]?.size ?? 0) * 1.5) at++
    }
    return [{ block: at, title, depth }]
  })
}

/** 字号比正文大的几行。挨着的几行是同一个标题 */
function headingCuts(blocks: Block[], places: Place[]): Mark[][] {
  const heads: (Mark & { size: number; end: number })[] = []
  blocks.forEach((b, i) => {
    if (b.type !== 'text' || b.style !== 'heading') return
    const last = heads.at(-1)
    const { size = 0, page } = places[i] ?? {}
    if (last && last.end === i - 1 && places[last.end]?.page === page && last.title.length + b.text.length <= 80) {
      last.title += `${/[!-~]$/.test(last.title) && /^[!-~]/.test(b.text) ? ' ' : '\u3000'}${b.text}`
      last.size = Math.max(last.size, size)
      last.end = i
    } else heads.push({ block: i, title: b.text, depth: 1, size, end: i })
  })
  const sizes = [...new Set(heads.map((h) => Math.round(h.size * 2) / 2))].sort((a, b) => b - a)
  return sizes.flatMap((size) => {
    const list = heads.filter((h) => h.size >= size * 0.96)
    return list.length >= 2 ? [list] : []
  })
}

const PLAIN_NUMBER = /^([\d０-９]+|[〇一二三四五六七八九十百]+|[ivxlc]+)(?:[\s\u3000.、．]|$)/i
/** 字号没有变化，只看写法像不像章的名字 */
function titleCuts(blocks: Block[], places: Place[]): Mark[] {
  const all = blocks.flatMap((b, block) => (b.type === 'text' && places[block]?.apart && looksLikeTitle(b) && !LEADER.test(b.text) ? [{ block, title: b.text, depth: /^(?:第.+?[部編巻]|part|book|volume)/i.test(b.text) ? 1 : 2 }] : []))
  // 一连好几个、中间没有正文的，是印出来的目录
  const groups: Mark[][] = []
  for (const cut of all) {
    const last = groups.at(-1)?.at(-1)
    if (last && lengthOf(blocks.slice(last.block + 1, cut.block)) < 40) groups.at(-1)?.push(cut)
    else groups.push([cut])
  }
  const single = groups.filter((g) => g.length < 3).flat()
  const named = single.filter((c) => !PLAIN_NUMBER.test(c.title))
  if (named.length >= 2) return named
  // 只有数字的，要从一开始一个一个往上数
  let last = 0
  const counted = single.filter((c) => {
    const text = PLAIN_NUMBER.exec(c.title)?.[1]
    if (!text) return true
    const value = pageNumber(text)?.value
    if (value === undefined || (value !== last + 1 && value !== 1)) return false
    last = value
    return true
  })
  return counted.length >= 3 ? counted : named
}

/** 什么都找不到时，在分隔或换页的地方切开，不从一段的中间切 */
function chunkCuts(blocks: Block[], places: Place[]): Mark[] {
  const cuts: Mark[] = [{ block: 0, title: '', depth: 1 }]
  let rest = lengthOf(blocks)
  let size = 0
  blocks.forEach((b, i) => {
    const turned = places[i]?.page !== places[i - 1]?.page
    const good = size >= CHUNK * 0.8 && (blocks[i - 1]?.type === 'break' || (b.type === 'text' && b.style === 'heading'))
    if ((good || (size >= CHUNK && turned) || size >= CHUNK * 1.3) && rest > CHUNK * 0.3) {
      cuts.push({ block: i, title: '', depth: 1 })
      size = 0
    }
    const length = lengthOf([b])
    size += length
    rest -= length
  })
  return cuts
}

export function chaptersOf(blocks: Block[], places: Place[], bookmarks: Bookmark[]): { chapters: Chapter[]; outline: Manuscript['outline'] } {
  const leaves = [{ blocks, linear: true, types: '' }]
  const cut = (list: Mark[]) =>
    slice(
      list.map((c) => ({ ...c, page: 0 })),
      leaves,
    )
  const long = lengthOf(blocks) >= CHUNK * 1.5
  let best: { outline: Manuscript['outline']; sections: Section[] } | null = null
  const sources: [Manuscript['outline'], () => Mark[][]][] = [
    ['bookmarks', () => [bookmarkCuts(bookmarks, blocks, places)]],
    ['headings', () => headingCuts(blocks, places)],
    ['titles', () => [titleCuts(blocks, places)]],
  ]
  search: for (const [outline, lists] of sources) {
    for (const list of lists()) {
      if (!list.length) continue
      const sections = cut(list)
      if (reliable(sections)) {
        best = { outline, sections }
        break search
      }
      if (!long) best ??= { outline, sections }
    }
  }
  const { outline, sections } = best ?? { outline: 'pages' as const, sections: cut(long ? chunkCuts(blocks, places) : []) }
  const chapters = classify(mergeParts(sections)).map(finish)
  return { chapters: chapters.filter((c) => c.blocks.length), outline }
}
