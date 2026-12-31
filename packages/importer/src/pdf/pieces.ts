import type { PdfPage, Piece } from './types.ts'

/** pdf.js 给的一截字里用得到的部分 */
export interface RawItem {
  str: string
  width: number
  height: number
  transform: readonly number[]
  /** 竖排的字体：一个字接一个字往下画 */
  vertical: boolean
}
type Matrix = readonly number[]
/** 先做 b，再做 a */
export function times(a: Matrix, b: Matrix): number[] {
  const [a0 = 1, a1 = 0, a2 = 0, a3 = 1, a4 = 0, a5 = 0] = a
  const [b0 = 1, b1 = 0, b2 = 0, b3 = 1, b4 = 0, b5 = 0] = b
  return [a0 * b0 + a2 * b1, a1 * b0 + a3 * b1, a0 * b2 + a2 * b3, a1 * b2 + a3 * b3, a0 * b4 + a2 * b5 + a4, a1 * b4 + a3 * b5 + a5]
}

/** 占一整格的字 */
export const WIDE = '\\u1100-\\u11ff\\u2e80-\\u303f\\u3040-\\u30ff\\u3100-\\u31ff\\u3200-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\ufe30-\\ufe4f\\uff01-\\uff60\\uffe0-\\uffe6\\u{20000}-\\u{3ffff}'
const ONE_WIDE = new RegExp(`^[${WIDE}]`, 'u')
/** 开头的一个字占一整格 */
export const isWide = (text: string): boolean => ONE_WIDE.test(text)
/** 排得松时 pdf.js 会在全角字之间补空格，去掉。“第一章 雨”里的那一个是真的 */
const GAP = new RegExp(`(?<=[${WIDE}])(?<!第[〇一二三四五六七八九十百千\\d０-９]+[章話部編篇回幕節巻夜])[ \\u00a0]+(?=[${WIDE}])`, 'gu')

/** 竖排专用的标点换回平常的写法 */
const UPRIGHT = new Map([...'︐︑︒︓︔︕︖︗︘︙︰︱︲︳︴︵︶︷︸︹︺︻︼︽︾︿﹀﹁﹂﹃﹄﹇﹈'].map((c, i) => [c, [...'，、。：；！？〖〗…‥—–＿＿（）｛｝〔〕【】《》〈〉「」『』［］'][i] ?? c]))
const FORMS = /[\ufe10-\ufe19\ufe30-\ufe48]/g
/** 部首编号的字：看起来和汉字一样，编号不一样，查词典和分词都会认错。前一半没有标准的换法，按日语的字形写在这里 */
const RADICALS = /[\u2e80-\u2fd5]/g
const PLAIN = new Map([...'⺟母⺠民⺩王⺬示⺽臼⻁虎⻄西⻆角⻑長⻗雨⻘青⻝食⻣骨⻤鬼⻨麦⻩黄⻫斉⻭歯⻯竜⻲亀⼾戸⾭青⿈黄⿊黒'.matchAll(/(.)(.)/gu)].map(([, from = '', to = '']) => [from, to]))
/** 没有对应文字的字形：控制字符、自造的编号、没有分配的编号 */
const UNKNOWN = /[\p{Cc}\p{Co}\p{Cn}\p{Cs}\ufffd]/gu
const INVISIBLE = /[\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]|[\ufe00-\ufe0f]|[\u{e0100}-\u{e01ef}]/gu
/** 日语和英语的书里不会成片出现的文字。多了就是对应关系错了 */
const FOREIGN = /[\u0180-\u02ff\u0400-\u1fff\ua000-\uabff\uac00-\ud7ff\ufb50-\ufdff\ufe70-\ufefc]/g

/** 最后一个字。不把整段拆开 */
export const lastOf = (text: string): string => [...text.slice(-2)].at(-1) ?? ''
export const flat = (text: string): string => text.replace(/[\s\u3000]/g, '')
/** spaces：书名和目录是人写的，空格都留着 */
export function clean(raw: string, spaces = false): { text: string; unknown: number; foreign: number } {
  const unknown = raw.replace(/[\t\n\r]/g, ' ').match(UNKNOWN)?.length ?? 0
  const text = raw
    .replace(/[\t\n\r]/g, ' ')
    .replace(UNKNOWN, '')
    .replace(INVISIBLE, '')
    .replace(FORMS, (c) => UPRIGHT.get(c) ?? c)
    .replace(RADICALS, (c) => PLAIN.get(c) ?? c.normalize('NFKC'))
    .normalize('NFC')
    .replace(GAP, spaces ? ' ' : '')
    .trim()
  return { text, unknown, foreign: text.match(FOREIGN)?.length ?? 0 }
}

/** 字的上边到基线，占字号的多少 */
const ASCENT = 0.88
const single = (p: Piece) => p.text.length <= 2 && [...p.text].length === 1
const quarter = (m: Matrix): number | null => {
  const angle = (Math.atan2(m[1] ?? 0, m[0] ?? 0) * 180) / Math.PI
  const n = Math.round(angle / 90)
  return Math.abs(angle - n * 90) <= 4 ? (n + 4) % 4 : null
}

/** 把放歪的一页转正。turned 是字顺时针转了几个 90 度 */
export const uprightOf = (turned: number, w: number, h: number): Matrix | null => [null, [0, -1, 1, 0, 0, w], [-1, 0, 0, -1, w, h], [0, 1, -1, 0, h, 0]][turned] ?? null

const centerX = (p: Piece) => p.x + p.w / 2
/**
 * 竖排的书有的一个字一个字画。紧挨着往下画的接成一截，长书能省下九成多的内存，排起来也快。
 * 只接连着画的全角字，隔开的、大小不同的不接。
 */
function stack(last: Piece | undefined, next: Piece): boolean {
  const { size, text } = next
  if (!last || last.size !== size || !isWide(text) || !single(next) || !(last.flow === 'down' || (single(last) && isWide(last.text)))) return false
  if (Math.abs(centerX(last) - centerX(next)) > size * 0.1 || Math.abs(next.y - last.y - last.h) > size * 0.15) return false
  last.x = centerX(last) - size / 2
  last.w = size
  last.h = next.y + next.h - last.y
  last.text += text
  last.flow = 'down'
  return true
}

/** 一页里的字换成从左上角量的方块。整页横过来放的先转正 */
export function readPieces(items: readonly RawItem[], view: { width: number; height: number; transform: Matrix }): PdfPage {
  const list = items.flatMap((item) => {
    if (!item.str.trim()) return []
    const m = times(view.transform, item.transform)
    return m.every(Number.isFinite) ? [{ ...clean(item.str), item, m, turn: quarter(m) }] : []
  })
  const count = [0, 0, 0, 0]
  for (const { text, turn } of list) if (turn !== null) count[turn] = (count[turn] ?? 0) + flat(text).length
  const total = count.reduce((a, b) => a + b, 0)
  // 竖排里的外语词本来就是横着躺的，只有几乎整页都这样才是页面放歪了
  const turned = total
    ? Math.max(
        0,
        count.findIndex((n) => n >= total * 0.8),
      )
    : 0
  const { width: w, height: h } = view
  const upright = uprightOf(turned, w, h)
  const page: PdfPage = { ...(turned && { turned }), width: turned % 2 ? h : w, height: turned % 2 ? w : h, pieces: [], tilted: [], unknown: 0, foreign: 0, letters: 0 }
  for (const { text, unknown, foreign, item, m: raw } of list) {
    page.unknown += unknown
    page.foreign += foreign
    page.letters += flat(text).length + unknown
    if (!text) continue
    const m = upright ? times(upright, raw) : raw
    const turn = quarter(m)
    const [, , c = 0, d = 0, x = 0, y = 0] = m
    const size = Math.hypot(c, d)
    if (size < 0.5 || (turn !== 0 && (turn !== 1 || item.vertical))) page.tilted.push(text)
    // 竖排字体的位置是这个字的上边正中
    else if (item.vertical) page.pieces.push({ text, x: x - size / 2, y, w: size, h: item.height, size, flow: 'down' })
    else if (turn === 1) page.pieces.push({ text, x: x - size * (1 - ASCENT), y, w: size, h: item.width, size, flow: 'down' })
    else {
      const piece: Piece = { text, x, y: y - size * ASCENT, w: item.width, h: size, size, flow: 'across' }
      if (!stack(page.pieces.at(-1), piece)) page.pieces.push(piece)
    }
  }
  return page
}

/** 每个字在这一截里从哪里到哪里。没有字体的宽度表，按全角、半角估 */
export function spread(text: string, from: number, length: number): { char: string; from: number; to: number }[] {
  const chars = [...text]
  const weights = chars.map((c) => (isWide(c) ? 1 : /[ilj.,'’|!:;]/.test(c) ? 0.3 : /[mwMW—…]/.test(c) ? 0.8 : 0.5))
  const unit = length / (weights.reduce((a, b) => a + b, 0) || 1)
  let at = from
  return chars.map((char, i) => {
    const start = at
    at += (weights[i] ?? 0) * unit
    return { char, from: start, to: at }
  })
}

const CJK = new RegExp(`[${WIDE}]`, 'gu')
/** 这一页的字是往右排还是往下排。正的是竖排，负的是横排，绝对值是有几个字能作证 */
export function directionOf(page: PdfPage): number {
  let votes = 0
  let last: Piece | undefined
  for (const p of page.pieces) {
    const length = p.text.match(CJK)?.length ?? 0
    if (p.flow === 'down') votes += length
    else if (!single(p)) votes -= flat(p.text).length
    // 一个字一个字摆的，看下一个字在右边还是在下面
    else if (last && single(last) && last.flow === 'across') {
      const size = Math.max(p.size, last.size)
      const right = p.x - last.x
      const down = p.y - last.y
      if (Math.abs(right) < size * 0.35 && down > size * 0.5 && down < size * 2.2) votes++
      else if (Math.abs(down) < size * 0.35 && right > size * 0.2 && right < size * 2.2) votes--
    }
    last = p
  }
  return votes
}
