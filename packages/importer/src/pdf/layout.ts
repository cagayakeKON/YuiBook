import type { Mark } from '../types.ts'
import { flat, isWide, lastOf, spread } from './pieces.ts'
import type { PdfPage, PdfPicture, Piece } from './types.ts'

/**
 * 横排和竖排用同一套尺子：from、to 顺着字走的方向量，top、bottom 顺着换行的方向量。
 * 横排的 from 是离左边多远，top 是离上边多远；竖排的 from 是离上边多远，top 是离右边多远。
 * 这样注音总在它那一行的前面，分栏和分段也只写一遍。
 */
export interface Run {
  text: string
  from: number
  to: number
  top: number
  bottom: number
  size: number
}
/** 印在同一条线上的字。两栏的左右两行也可能在同一条线上 */
export interface Row extends Omit<Run, 'text'> {
  runs: Run[]
  /** 挂在这一行上的注音和着重点 */
  ruby: Run[]
  dots: Run[]
}
/** 和正文的方向不一样的字，位置照页面量。竖排书里横着印的书名和页码就在这里 */
export interface Aside {
  text: string
  y: number
  x: number
  w: number
  h: number
  size: number
}
/** 一张图，用和字一样的尺子量 */
interface Shown extends Omit<Run, 'text' | 'size'> {
  picture: PdfPicture
}
export interface Sheet {
  /** 第几页，从 0 开始 */
  page: number
  vertical: boolean
  rows: Row[]
  asides: Aside[]
  pictures: Shown[]
  /** 正文多大的字 */
  body: number
  /** 纸有多高、多宽，照页面量 */
  height: number
  width: number
}
/** 排好的一行，已经有文字和注音 */
export interface Line extends Omit<Run, 'text'> {
  text: string
  marks: Mark[]
  page: number
  vertical: boolean
  /** 离这一页的上边多远，找目录指的位置用 */
  y: number
  /** 只能自己是一段：夹在边上的字、图下面的说明 */
  alone?: boolean
  /** 这一行其实是一张图，没有字。over：有几行正文印在图上，图排在它们后面 */
  picture?: PdfPicture
  over?: boolean
}
/** 一栏。side 是这一页的第几栏，用来和别的页同一栏比对左右边 */
export interface Column {
  lines: Line[]
  side: string
}
/** 没有写进正文、但也不算丢掉的字 */
export interface Spent {
  /** 重影、注释的编号、着重点、行末的连字号 */
  letters: number
  ruby: { source: number; read: number; letters: number }
}
export const spent = (): Spent => ({ letters: 0, ruby: { source: 0, read: 0, letters: 0 } })

const middle = (r: Pick<Run, 'top' | 'bottom'>) => (r.top + r.bottom) / 2
const center = (r: Pick<Run, 'from' | 'to'>) => (r.from + r.to) / 2
/** 一页上的字可能有几万截，不能一次全摊开给 Math.min */
const lowest = <T>(list: readonly T[], of: (it: T) => number): number => list.reduce((n, it) => Math.min(n, of(it)), Number.POSITIVE_INFINITY)
const highest = <T>(list: readonly T[], of: (it: T) => number): number => list.reduce((n, it) => Math.max(n, of(it)), Number.NEGATIVE_INFINITY)
export const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

/** 最多的字用的是多大的字号 */
export function bodySize(list: Iterable<{ text: string; size: number }>): number {
  const sizes = new Map<number, number>()
  for (const { text, size } of list) {
    const key = Math.round(size * 4) / 4
    sizes.set(key, (sizes.get(key) ?? 0) + flat(text).length)
  }
  let best = 0
  let most = 0
  for (const [size, n] of sizes) if (n > most) [best, most] = [size, n]
  return best || 10
}

const KANA = /^[\u3041-\u309f\u30a0-\u30ff・\s]+$/
/** 竖排里横着放的一两个数字、字母，占的还是一格 */
const inCell = (p: Piece) => [...p.text].length === 1 || (/^[!-~]{2,4}$/.test(p.text) && p.w <= p.size * 1.6)
const centerX = (p: Piece) => p.x + p.w / 2

/** 竖排的正文从多高到多高。只看上下连着的字，页眉和页码横着印，连不上 */
function tallOf(pieces: Piece[]): { top: number; bottom: number } | null {
  const found = pieces.filter((p) => p.flow === 'down')
  const cells = pieces.filter((p) => p.flow === 'across' && inCell(p)).sort((a, b) => centerX(a) - centerX(b))
  for (let i = 0; i < cells.length; ) {
    const column: Piece[] = []
    const head = cells[i] as Piece
    while (i < cells.length && centerX(cells[i] as Piece) - centerX(head) < head.size * 0.5) column.push(cells[i++] as Piece)
    column.sort((a, b) => a.y - b.y)
    column.forEach((p, n) => {
      const close = (o: Piece | undefined) => o && Math.min(o.size, p.size) > Math.max(o.size, p.size) * 0.9 && Math.abs(o.y - p.y) < Math.max(o.size, p.size) * 1.8 && Math.abs(o.y - p.y) > p.size * 0.4
      if (close(column[n - 1]) || close(column[n + 1])) found.push(p)
    })
  }
  return found.length ? { top: lowest(found, (p) => p.y), bottom: highest(found, (p) => p.y + p.h) } : null
}

function runsOf(page: PdfPage, vertical: boolean, forced: boolean): { runs: Run[]; asides: Aside[] } {
  const runs: Run[] = []
  const asides: Aside[] = []
  const { width } = page
  const tall = vertical ? tallOf(page.pieces) : null
  const body = bodySize(page.pieces)
  for (const p of page.pieces) {
    const { text, x, y, w, h, size } = p
    // 紧贴着正文的小号数字是页码
    const slack = size * (size < body * 0.92 && !KANA.test(text) ? -0.1 : 0.3)
    const outside = tall && (y + h < tall.top - slack || y > tall.bottom + slack)
    if (!vertical) {
      if (p.flow === 'across') runs.push({ text, from: x, to: x + w, top: y, bottom: y + h, size })
      else if (forced) runs.push(...spread(text, y, h).map((c) => ({ text: c.char, from: x, to: x + w, top: c.from, bottom: c.to, size })))
      else asides.push({ text, x, y, w, h, size })
    } else if (p.flow === 'down') runs.push({ text, from: y, to: y + h, top: width - x - w, bottom: width - x, size })
    else if (outside) asides.push({ text, x, y, w, h, size })
    else if (inCell(p)) runs.push({ text, from: y, to: y + h, top: width - centerX(p) - size / 2, bottom: width - centerX(p) + size / 2, size })
    else if (forced) runs.push(...spread(text, x, w).map((c) => ({ text: c.char, from: y, to: y + h, top: width - c.to, bottom: width - c.from, size })))
    else asides.push({ text, x, y, w, h, size })
  }
  return { runs, asides }
}

const DOTS = /^[・･•●○﹅﹆丶ヽ、゛*\s]+$/
/** 正文右上角的注释编号 */
const REFERENCE = /^[[(（［]?[\d*＊†‡]{1,3}[\])）］]?$/

/** 同一条线上的字放在一起。小字分开看：叠在行里的是上标，紧挨在一行前面的是注音 */
function rowsOf(all: Run[], body: number, used: Spent): Row[] {
  const order = (list: Run[]) => list.sort((a, b) => middle(a) - middle(b) || a.from - b.from)
  const group = (list: Run[]): Row[] => {
    const rows: Row[] = []
    for (const r of order(list)) {
      const row = rows.slice(-3).findLast((o) => Math.abs(middle(o) - middle(r)) < Math.min(o.size, r.size) * 0.45)
      if (row) {
        row.runs.push(r)
        row.from = Math.min(row.from, r.from)
        row.to = Math.max(row.to, r.to)
      } else rows.push({ runs: [r], ruby: [], dots: [], from: r.from, to: r.to, top: r.top, bottom: r.bottom, size: r.size })
    }
    return rows
  }
  const letters = all.filter((r) => r.text.trim())
  const isDrop = (r: Run) => r.size >= body * 1.8 && /^["“‘'「『]?\p{L}$/u.test(r.text)
  const rows = group(letters.filter((r) => r.size >= body * 0.75 && !isDrop(r)))

  // 占两三行高的首字母，接到旁边第一行的开头
  for (const cap of letters.filter(isDrop)) {
    const beside = rows.filter((r) => middle(r) > cap.top - body * 0.5 && middle(r) < cap.bottom + body * 0.3 && r.from >= cap.to - body * 0.3 && r.from <= cap.to + body * 2)
    const [first] = beside
    if (beside.length < 2 || !first) {
      rows.push(...group([cap]))
      continue
    }
    first.runs.push({ ...cap, to: Math.max(cap.to, first.from), size: first.size })
    for (const r of beside) r.from = cap.from
  }

  // 小字只和高度差不多的几行比，不从头找一遍
  const step = body * 2
  const bands = new Map<number, Row[]>()
  for (const row of rows)
    for (let n = Math.floor((row.top - row.size) / step); n <= Math.floor(row.bottom / step); n++) {
      const band = bands.get(n)
      if (band) band.push(row)
      else bands.set(n, [row])
    }
  const around = (r: Run) => bands.get(Math.floor(middle(r) / step)) ?? []
  const small: Run[] = []
  for (const r of letters) {
    if (r.size >= body * 0.75) continue
    const row = around(r).find((o) => Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) >= (r.bottom - r.top) * 0.5 && r.from < o.to + o.size * 2 && r.to > o.from - o.size * 2)
    if (!row) small.push(r)
    else if (REFERENCE.test(r.text) && r.bottom <= row.bottom - row.size * 0.2 && !row.runs.some((o) => /\d$/.test(o.text) && Math.abs(o.to - r.from) < row.size * 0.2)) used.letters += flat(r.text).length
    else row.runs.push(r)
  }
  const loose: Run[] = []
  for (const r of small) {
    const near = (o: Row) => o.top - r.bottom
    const base = around(r)
      .filter((o) => o.size >= r.size * 1.5 && near(o) > -o.size * 0.4 && near(o) < o.size * 0.45 && center(r) < o.to + o.size && center(r) > o.from - o.size)
      .sort((a, b) => Math.abs(near(a)) - Math.abs(near(b)))[0]
    if (base && DOTS.test(r.text)) base.dots.push(r)
    else if (base && KANA.test(r.text)) base.ruby.push(r)
    else loose.push(r)
  }
  rows.push(...group(loose))

  for (const row of rows) {
    row.runs.sort((a, b) => a.from - b.from)
    // 有的软件把同一个字错开一点画两遍，装成粗体
    row.runs = row.runs.filter((r, i) => {
      const twin = row.runs.slice(Math.max(0, i - 2), i).some((o) => o.text === r.text && Math.abs(o.from - r.from) < r.size * 0.12)
      if (twin) used.letters += flat(r.text).length
      return !twin
    })
    row.from = Math.min(
      row.from,
      lowest(row.runs, (r) => r.from),
    )
    row.to = highest(row.runs, (r) => r.to)
    row.size = bodySize(row.runs)
  }
  return rows.sort((a, b) => middle(a) - middle(b))
}

export function sheetOf(page: PdfPage, index: number, vertical: boolean, forced: boolean, used: Spent): Sheet {
  const { runs, asides } = runsOf(page, vertical, forced)
  const body = bodySize(runs)
  // 横着印的书名和页码可能一个字一截，先接起来
  const joined: Aside[] = []
  for (const a of asides.sort((p, q) => p.y - q.y || p.x - q.x)) {
    const last = joined.at(-1)
    if (vertical && last && Math.abs(last.y - a.y) < a.size * 0.3 && a.x >= last.x) {
      last.text += spaceBetween(last.text, a.text, a.x - last.x - last.w, a.size) + a.text
      last.w = a.x + a.w - last.x
    } else joined.push({ ...a })
  }
  const pictures = (page.pictures ?? []).map((picture): Shown => {
    const { x, y, w, h } = picture
    return vertical ? { picture, from: y, to: y + h, top: page.width - x - w, bottom: page.width - x } : { picture, from: x, to: x + w, top: y, bottom: y + h }
  })
  return { page: index, vertical, rows: rowsOf(runs, body, used), asides: joined, pictures, body, height: page.height, width: page.width }
}
export const textOfRow = (row: Row): string => row.runs.map((r) => r.text).join(' ')

/* ---------- 分栏 ---------- */

/** 一行里连在一起的一截 */
interface Strip {
  row: Row
  runs: Run[]
  from: number
  to: number
}
function stripsOf(row: Row, runs: Run[], gap: number): Strip[] {
  const out: Strip[] = []
  for (const r of runs) {
    const last = out.at(-1)
    if (last && r.from - last.to < gap) {
      last.runs.push(r)
      last.to = Math.max(last.to, r.to)
    } else out.push({ row, runs: [r], from: r.from, to: r.to })
  }
  return out
}
type Part = Pick<Strip, 'row' | 'runs'>
const side = (list: Strip[]) => {
  const [from, to] = [lowest(list, (s) => s.from), highest(list, (s) => s.to)]
  return { from, to, width: to - from }
}
/** 中间有没有一条从上到下的空白。known 是别的页都有的那一条，这一页的另一栏只有一两行也认 */
export function gutterOf(parts: Part[], body: number, known: number | null = null): number | null {
  const strips = parts.flatMap((p) => stripsOf(p.row, p.runs, body * 0.9))
  if (strips.length < 2) return null
  const whole = side(strips)
  const check = (at: number): boolean => {
    const crossed = new Set(strips.filter((s) => s.from < at && s.to > at).map((s) => s.row))
    const rest = strips.filter((s) => !crossed.has(s.row))
    const [left, right] = [rest.filter((s) => s.to <= at), rest.filter((s) => s.from >= at)]
    const rows = (list: Strip[]) => new Set(list.map((s) => s.row)).size
    const least = known === null ? 4 : 1
    if (crossed.size > parts.length / 2 || rows(left) < least || rows(right) < least) return false
    const [a, b] = [side(left), side(right)]
    if (b.from - a.to < body * 0.9) return false
    // 目录右边只有页码、表格里只有一两个字的，不是两栏
    if (known !== null) return true
    const full = (list: Strip[], width: number) => median(list.map((s) => s.to - s.from)) >= width * 0.35
    return Math.min(a.width, b.width) >= whole.width * 0.2 && full(left, a.width) && full(right, b.width)
  }
  if (known !== null) return check(known) ? known : null
  // 从左到右走一遍，记住每一处空白上面压着几截字
  const edges = [...new Set(strips.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b)
  const opens = Float64Array.from(strips, (s) => s.from).sort()
  const ends = Float64Array.from(strips, (s) => s.to).sort()
  let [opened, ended] = [0, 0]
  const spaces = edges
    .slice(1)
    .map((to, i) => {
      const from = edges[i] ?? to
      const at = (from + to) / 2
      while ((opens[opened] ?? at) < at) opened++
      while ((ends[ended] ?? Number.POSITIVE_INFINITY) <= at) ended++
      return { at, width: to - from, over: opened - ended }
    })
    .filter((s) => s.over <= parts.length / 2 && s.at > whole.from + whole.width * 0.2 && s.at < whole.to - whole.width * 0.2)
    .sort((a, b) => a.over - b.over || b.width - a.width)
  return spaces.slice(0, 6).find((s) => check(s.at))?.at ?? null
}

/** 一行字，或者已经排好的一张图、一句图注 */
interface Item extends Part {
  line?: Line
}
/** 图注和图隔着不到三行，左右也对得上 */
const captions = (a: Aside, { x, y, w, h }: PdfPicture) => a.x + a.w / 2 > x && a.x + a.w / 2 < x + w && (Math.abs(a.y - y - h) < a.size * 3 || Math.abs(y - a.y - a.h) < a.size * 3)

/** 图插到一行一行的字中间：排在下一行的前面。有正文印在图上的，排在那几行的后面 */
function mixed(sheet: Sheet, rows: Item[]): Item[] {
  if (!sheet.pictures.length) return rows
  const { body, page, vertical } = sheet
  const inside = (row: Row, p: Shown) => middle(row) > p.top && middle(row) < p.bottom && center(row) > p.from && center(row) < p.to
  // 几张图并排时，按字走的方向一张一张来
  const order = [...sheet.pictures].sort((a, b) => Math.round((a.top - b.top) / (body * 2)) || a.from - b.from)
  const slots = new Map<number, Item[]>()
  for (const p of order) {
    const { picture, from, to, top, bottom } = p
    const over = rows.findLastIndex(({ row }) => inside(row, p))
    const next = rows.findIndex(({ row }) => middle(row) > top)
    const at = over >= 0 ? over + 1 : next < 0 ? rows.length : next
    const base = { text: '', marks: [], page, vertical, size: body }
    const row: Row = { from, to, top, bottom, size: body, runs: [], ruby: [], dots: [] }
    const lines: Line[] = [{ ...base, from, to, top, bottom, y: picture.y, picture, ...(over >= 0 && { over: true }) }]
    // 竖排书的图注常常横着印
    for (const a of sheet.asides.filter((it) => captions(it, picture))) lines.push(asideOf(a, sheet))
    sheet.asides = sheet.asides.filter((it) => !captions(it, picture))
    slots.set(at, [...(slots.get(at) ?? []), ...lines.map((line) => ({ row, runs: [], line }))])
  }
  return [...rows.flatMap((r, i) => [...(slots.get(i) ?? []), r]), ...(slots.get(rows.length) ?? [])]
}
const asideOf = (a: Aside, { page, vertical }: Sheet): Line => ({ text: a.text, marks: [], from: 0, to: 0, top: 0, bottom: a.size, size: a.size, page, vertical, y: a.y, alone: true })
const partsOf = (sheet: Sheet): Item[] => sheet.rows.map((row) => ({ row, runs: row.runs }))
/** 这一页自己看得出来的分栏 */
export const ownGutter = (sheet: Sheet): number | null => gutterOf(partsOf(sheet), sheet.body)

/**
 * 按读的顺序排好这一页的每一栏。横跨两栏的行和图把上下分开，各读各的。
 * own 是这一页自己的分栏，known 是别的页都有的那一条。
 */
export function columnsOf(sheet: Sheet, own: number | null, known: number | null, used: Spent): Column[] {
  const { body } = sheet
  const columns: Column[] = []
  const lines = (list: Item[]) => list.map((p) => p.line ?? lineOf(p, sheet, used))
  const read = (parts: Item[], name: string, at: number | null) => {
    if (!parts.length) return
    if (at === null) {
      columns.push({ side: name, lines: lines(parts) })
      return
    }
    let [left, right]: [Item[], Item[]] = [[], []]
    const next = (list: Item[], child: string) =>
      read(
        list,
        child,
        name.length < 2
          ? gutterOf(
              list.filter((p) => !p.line),
              body,
            )
          : null,
      )
    const flush = () => {
      next(left, `${name}1`)
      next(right, `${name}2`)
      ;[left, right] = [[], []]
    }
    let wide: Item[] = []
    const flushWide = () => {
      if (wide.length) columns.push({ side: `${name}0`, lines: lines(wide) })
      wide = []
    }
    for (const p of parts) {
      const { row, line } = p
      const crossed = line ? row.from < at - body && row.to > at + body : stripsOf(row, p.runs, body * 0.9).some((s) => s.from < at && s.to > at)
      if (crossed) {
        flush()
        wide.push(p)
        continue
      }
      flushWide()
      if (line) {
        ;(center(row) <= at ? left : right).push(p)
        continue
      }
      const [a, b] = [p.runs.filter((r) => r.to <= at), p.runs.filter((r) => r.to > at)]
      if (a.length) left.push({ row, runs: a })
      if (b.length) right.push({ row, runs: b })
    }
    flush()
    flushWide()
  }
  const rows = partsOf(sheet)
  read(mixed(sheet, rows), '', own ?? (known === null ? null : gutterOf(rows, body, known)))
  const asides = sheet.asides.map((a) => asideOf(a, sheet))
  // 印在上半页的先读，其余的放到这一页最后
  const [before, after] = [asides.filter((a) => a.y < sheet.height / 2), asides.filter((a) => a.y >= sheet.height / 2)]
  return [...(before.length ? [{ side: 'a', lines: before }] : []), ...columns, ...(after.length ? [{ side: 'z', lines: after }] : [])]
}

/* ---------- 一行的文字 ---------- */

/** 两截字中间要不要空：中文、日文的字之间只有空出大半格才算，外语看有没有一个空格的宽度 */
function spaceBetween(before: string, after: string, gap: number, size: number): string {
  const wide = isWide(after) && isWide(lastOf(before))
  if (wide) return gap >= size * 0.75 ? '\u3000' : ''
  const mixed = isWide(after) || isWide(lastOf(before))
  return gap >= size * (mixed ? 0.4 : 0.12) ? ' ' : ''
}

interface Cell {
  from: number
  to: number
  at: number
  end: number
  kanji: boolean
}
const KANJI = /^[々〇〻ヶ\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}]$/u

function lineOf({ row, runs }: Part, sheet: Sheet, used: Spent): Line {
  let text = ''
  let end = 0
  const cells: Cell[] = []
  for (const r of runs) {
    if (text) text += spaceBetween(text, r.text, r.from - end, row.size)
    for (const c of spread(r.text, r.from, r.to - r.from)) {
      cells.push({ from: c.from, to: c.to, at: text.length, end: text.length + c.char.length, kanji: KANJI.test(c.char) })
      text += c.char
    }
    end = r.to
  }
  const from = runs[0] === row.runs[0] ? row.from : lowest(runs, (r) => r.from)
  const to = highest(runs, (r) => r.to)
  const mine = (r: Run) => center(r) > from - row.size && center(r) < to + row.size
  const marks = [...rubyOf(row.ruby.filter(mine), cells, row.size, used), ...dotsOf(row.dots.filter(mine), cells, used)]
  marks.sort((a, b) => a.at[0] - b.at[0])
  // 一个字母一个空格印出来的标题
  const plain = /^(?:\p{L} ){3,}\p{L}$/u.test(text) && !marks.length ? text.replaceAll(' ', '') : text
  return { text: plain, marks, from, to, top: row.top, bottom: row.bottom, size: row.size, page: sheet.page, vertical: sheet.vertical, y: sheet.vertical ? from : row.top }
}

/** 连在一起的汉字 */
function kanjiGroups(cells: Cell[]): Cell[][] {
  const groups: Cell[][] = []
  for (const cell of cells) {
    if (!cell.kanji) continue
    const last = groups.at(-1)
    if (last?.at(-1)?.end === cell.at) last.push(cell)
    else groups.push([cell])
  }
  return groups
}
const reach = (group: Cell[]) => ({ from: group[0]?.from ?? 0, to: group.at(-1)?.to ?? 0 })

/** 一个字一截的注音，下面是同一组汉字时接成一个 */
function joinRuby(list: Run[], groups: Cell[][]): Run[] {
  const home = (r: Run) => {
    const far = (g: Cell[]) => Math.max(0, reach(g).from - center(r), center(r) - reach(g).to)
    return groups.reduce<Cell[] | undefined>((best, g) => (best && far(best) <= far(g) ? best : g), undefined)
  }
  const out: Run[] = []
  for (const r of [...list].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1)
    if (last && r.from - last.to < r.size * 1.5 && home(r) && home(r) === home(last)) {
      last.text += r.text
      last.to = r.to
    } else out.push({ ...r })
  }
  return out
}

/** 注音对到下面的汉字。对不上的不硬塞，只记数，预览时会告诉用户 */
function rubyOf(list: Run[], cells: Cell[], size: number, used: Spent): Mark[] {
  if (!list.length) return []
  const all = kanjiGroups(cells)
  const runs = joinRuby(list, all)
  // 注音比字宽时会伸到旁边的字上，一个汉字只归离它最近的那一截
  const owner = new Map<Cell, { run: Run; far: number }>()
  for (const run of runs) {
    const whole = all.find((g) => g.length <= 4 && Math.abs(center(reach(g)) - center(run)) < size * 0.15 && run.from >= reach(g).from - size * 0.1)
    // 正对着一组字的中间，又没有别的注音：两三个假名管这一整组
    const wide = whole && !runs.some((o) => o !== run && o.to > reach(whole).from && o.from < reach(whole).to) ? whole : []
    for (const cell of cells) {
      if (!cell.kanji || (!wide.includes(cell) && Math.min(cell.to, run.to) - Math.max(cell.from, run.from) < (cell.to - cell.from) * 0.4)) continue
      const far = Math.abs(center(cell) - center(run))
      const now = owner.get(cell)
      if (!now || far < now.far) owner.set(cell, { run, far })
    }
  }
  const marks: Mark[] = []
  for (const run of runs) {
    used.ruby.source++
    used.ruby.letters += flat(run.text).length
    const groups = kanjiGroups(cells.filter((c) => owner.get(c)?.run === run))
    const [first] = groups
    const add = (from: Cell | undefined, to: Cell | undefined, value: string) => {
      if (from && to && value) marks.push({ at: [from.at, to.end], type: 'ruby', value })
    }
    const words = run.text.split(/\s+/).filter(Boolean)
    if (!first) {
      // 印在假名或外语词上的注音：正对着一个词才认
      const under = cells.filter((c) => c.to > c.from && Math.min(c.to, run.to) - Math.max(c.from, run.from) >= (c.to - c.from) * 0.5)
      if (!under.length || under.some((c) => c.to - c.from > size * 1.5)) continue
      add(under[0], under.at(-1), words.join(''))
    } else if (groups.length === 1 || words.length !== groups.length) add(first[0], groups.at(-1)?.at(-1), words.join(''))
    else words.forEach((word, i) => void add(groups[i]?.[0], groups[i]?.at(-1), word))
    used.ruby.read++
  }
  return marks
}
/** 每个字旁边一个点，连着的合成一处强调 */
function dotsOf(list: Run[], cells: Cell[], used: Spent): Mark[] {
  const marks: Mark[] = []
  const on = new Set<Cell>()
  for (const run of list) {
    used.letters += flat(run.text).length
    for (const c of cells) if (Math.min(c.to, run.to) - Math.max(c.from, run.from) > Math.min(c.to - c.from, run.to - run.from) * 0.5) on.add(c)
  }
  for (const c of cells) {
    if (!on.has(c)) continue
    const last = marks.at(-1)
    if (last?.at[1] === c.at) last.at[1] = c.end
    else marks.push({ at: [c.at, c.end], type: 'em' })
  }
  return marks
}
