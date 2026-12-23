import { type AnyNode, type Element, isTag, isText } from 'domhandler'
import { DomUtils } from 'htmlparser2'
import { childrenOf, find, nameOf, textOf, typesOf } from '../markup.ts'
import type { Block, Mark, TextStyle } from '../types.ts'

/** 夹在字里的图先占一个字的位置 */
export const OBJECT = '\ufffc'
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/
const BLOCKS = new Set('address article aside blockquote body caption center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header li main nav ol p pre section summary table tbody tfoot thead tr ul'.split(' '))
const SKIP = new Set('head script style template noscript iframe audio video source track link meta title rt rp rtc'.split(' '))
const EMPHASIS = new Set('em strong b i'.split(' '))
const EMPHASIS_CLASS = /(?:^|\s)(?:em-|bouten|sesame|em_|bold(?:\s|$)|italic(?:\s|$)|b(?:\s|$))/i
/** 用注音的位置印着重点 */
const DOTS = /^[・﹅﹆●○◎•﹒.、]+$/
/** 只有这些符号的一行是场景之间的分隔。…… 和 ―― 是正文 */
const BREAK = /^[×✕✖＊*⁎⁂◇◆☆★○●◎■□▽▼△▲※§❦❧☙•·∗~～#＃♦♢♠♣♥♡+＋=＝_＿-]+$/

export interface PictureRef {
  file: string
  width: number
  height: number
}
export interface PageContext {
  /** 图片地址或画在页面里的 SVG → 图片编号。找不到时 file 是空的 */
  picture(href: string | { svg: string }): PictureRef
  /** 链接指向的注释内容。不是注释返回 null */
  note(href: string, label: string, sure: boolean): string | null
}
export interface Page {
  blocks: Block[]
  /** 页面里的位置 → 从第几块开始 */
  ids: Map<string, number>
  /** 标题标签：第几块、第几级 */
  headings: { at: number; level: number; title: string }[]
  /** 原页面里看得见的 */
  seen: { characters: number; ruby: number; images: number }
  /** 这一页原来是什么：cover、toc、colophon 等 */
  types: string
}

const hidden = (e: Element) => 'hidden' in e.attribs || /display\s*:\s*none/i.test(e.attribs.style ?? '')
const isFootnote = (e: Element) => /\b(?:footnote|endnote|rearnote)\b/.test(typesOf(e)) && !/\bnoteref\b/.test(typesOf(e))
const count = (text: string) => text.replace(/[\s\u3000\u00ad\u200b\u2060\ufeff]/g, '').length

/** 只数原页面里的字、注音和图，和读出来的对一遍 */
function survey(node: AnyNode, seen: Page['seen']): void {
  if (isText(node)) seen.characters += count(node.data)
  if (!isTag(node)) {
    if ('children' in node) for (const c of node.children) survey(c, seen)
    return
  }
  const name = nameOf(node)
  if (name === 'rt' && count(DomUtils.textContent(node)) && !findUp(node, 'rtc')) seen.ruby++
  if (SKIP.has(name) || hidden(node) || isFootnote(node)) return
  if (name === 'img' || name === 'image') seen.images++
  if (name === 'svg') {
    if (!find(node, 'image')) seen.images++
    else survey(find(node, 'image') as Element, seen)
    return
  }
  for (const c of node.children) survey(c, seen)
}
function findUp(node: Element, name: string): boolean {
  for (let p = node.parent; p; p = p.parent) if (isTag(p) && nameOf(p) === name) return true
  return false
}

/** 一页网页 → 一段段文字、图片和分隔 */
export function readPage(root: Element, context: PageContext): Page {
  const page: Page = { blocks: [], ids: new Map(), headings: [], seen: { characters: 0, ruby: 0, images: 0 }, types: typesOf(root) }
  let text = ''
  let marks: Mark[] = []
  let pictures: (PictureRef & { alt: string; at: number })[] = []
  let blank = 0
  let events = 0
  let level = 0

  /** 还没决定要不要写出来的空白 */
  let gap = ''
  /** 从这里开始写了字。负数表示还没写 */
  let first = -1

  const write = (c: string) => {
    if (gap && text) {
      const cjk = CJK.test(text.at(-1) ?? '') || CJK.test(c)
      // 源文件里的换行：两边有中日文字时去掉。标题里的换行留一个空格
      text += gap === 'line' ? (cjk ? '' : ' ') : gap === 'title' && cjk ? '\u3000' : ' '
    }
    gap = ''
    if (first < 0) first = text.length
    text += c
  }
  const add = (raw: string) => {
    const clean = raw.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').replace(/[\u3040-\u30ff][\u3099\u309a]|\p{Script=Latin}\p{M}+/gu, (s) => s.normalize('NFC'))
    for (const part of clean.match(/[ \t\r\n\f]+|[^ \t\r\n\f]+/g) ?? []) {
      if (/[^ \t\r\n\f]/.test(part)) write(part)
      else gap ||= /[\r\n]/.test(part) ? 'line' : ' '
    }
  }
  /** 写进去的字在哪里。前面的空白不算 */
  const added = (run: () => void): [number, number] | null => {
    const outer = first
    first = -1
    run()
    const at = first
    if (outer >= 0 || at < 0) first = outer
    return at < 0 ? null : [at, text.length]
  }
  const push = (b: Block) => {
    if (blank >= 2 && page.blocks.length && page.blocks.at(-1)?.type !== 'break' && b.type !== 'break') page.blocks.push({ type: 'break' })
    blank = 0
    if (b.type === 'break' && (!page.blocks.length || page.blocks.at(-1)?.type === 'break')) return
    page.blocks.push(b)
  }
  const flush = (style: TextStyle) => {
    const from = /^[\s\u3000]*/.exec(text)?.[0].length ?? 0
    const to = Math.max(from, text.replace(/[\s\u3000]+$/, '').length)
    const body = text.slice(from, to)
    const indented = text.slice(0, from).includes('\u3000')
    const own = marks.map((m) => ({ ...m, at: [Math.max(0, m.at[0] - from), Math.min(body.length, m.at[1] - from)] as [number, number] })).filter((m) => m.at[1] > m.at[0] || m.type === 'note')
    const shown = pictures.map((p) => ({ ...p, at: p.at - from }))
    if (body || shown.length) events++
    text = ''
    gap = ''
    first = -1
    marks = []
    pictures = []
    const block = (p: PictureRef & { alt: string }): Block => ({ type: 'image', file: p.file, size: 'small', width: p.width, height: p.height, alt: p.alt })
    if (!body.replaceAll(OBJECT, '').trim()) {
      for (const p of shown) push(block(p))
      return
    }
    // 大图不夹在字里：放在这一段的前面或后面
    const big = shown.filter((p) => p.width > 300 || p.height > 300)
    const inline = take(
      body,
      own,
      big.map((p) => p.at),
    )
    for (const p of big) if (!body.slice(0, p.at).replaceAll(OBJECT, '').trim()) push(block(p))
    const symbols = inline.text.replace(/\s/g, '')
    if (symbols.length <= 20 && BREAK.test(symbols) && !inline.marks.length) {
      page.seen.characters -= count(symbols)
      push({ type: 'break' })
    } else push({ type: 'text', style, text: inline.text, marks: tidyMarks(inline.marks, style), indented })
    for (const p of big) if (body.slice(0, p.at).replaceAll(OBJECT, '').trim()) push(block(p))
  }

  const ruby = (e: Element, inner: (n: AnyNode) => void) => {
    let bases: [number, number][] = []
    let readings: string[] = []
    const settle = () => {
      const wanted = readings.filter(Boolean).length
      let made = 0
      if (readings.length && bases.length) {
        const [start, last] = [bases[0]?.[0] ?? 0, bases.at(-1)?.[1] ?? 0]
        const letters = [...text.slice(start, last)]
        let spans: [number, number][] = [[start, last]]
        if (readings.length === bases.length) spans = bases
        else if (readings.length === letters.length) {
          let at = start
          spans = letters.map((c) => {
            at += c.length
            return [at - c.length, at]
          })
        } else readings = [readings.join('')]
        spans.forEach((at, i) => {
          const value = readings[i]
          // 两层注音时，里面的一层已经记下了
          if (!value || at[1] <= at[0] || marks.some((m) => m.type === 'ruby' && m.at[0] < at[1] && m.at[1] > at[0])) return
          if (!DOTS.test(value)) made++
          marks.push(DOTS.test(value) ? { at, type: 'em' } : { at, type: 'ruby', value })
        })
      }
      // 几个假名合成一条、着重点、第二层，都不算少读了
      if (bases.length) page.seen.ruby -= wanted - made
      if (readings.length) {
        bases = []
        readings = []
      }
    }
    const base = (run: () => void) => {
      const at = added(run)
      if (at) bases.push(at)
    }
    const go = (nodes: AnyNode[]) => {
      let plain: AnyNode[] = []
      const close = () => {
        const list = plain
        plain = []
        if (!list.length) return
        settle()
        base(() => list.forEach(inner))
      }
      for (const c of nodes) {
        const name = isTag(c) ? nameOf(c) : ''
        if (name === 'rt') {
          close()
          readings.push(DomUtils.textContent(c).replace(/[\s\u3000]+/g, ''))
        } else if (name === 'rtc' || name === 'rp') close()
        else if (isTag(c) && name === 'rb') {
          close()
          settle()
          base(() => c.children.forEach(inner))
        } else if (!isText(c) || c.data.trim()) plain.push(c)
      }
      close()
    }
    go(e.children)
    settle()
  }

  const visit = (node: AnyNode, style: TextStyle, em: boolean): void => {
    if (isText(node)) {
      const at = added(() => add(node.data))
      if (em && at) marks.push({ at, type: 'em' })
      return
    }
    if (!isTag(node)) return
    const name = nameOf(node)
    if (SKIP.has(name) || hidden(node)) return
    const id = node.attribs.id ?? (name === 'a' ? node.attribs.name : undefined)
    if (id) {
      // 位置在一段的中间，就算这一段的开头
      if (!page.ids.has(id)) page.ids.set(id, page.blocks.length)
    }
    if (isFootnote(node)) return
    const type = typesOf(node)
    if (BLOCKS.has(name)) {
      const heading = /^h[1-6]$/.test(name)
      flush(style)
      const next: TextStyle = heading ? 'heading' : name === 'blockquote' ? 'quote' : name === 'pre' || /\b(?:poem|verse|stanza)\b/i.test(`${type} ${node.attribs.class ?? ''}`) ? 'verse' : style
      if (id) page.ids.set(id, page.blocks.length)
      const before = events
      const [outer, at] = [level, page.blocks.length]
      if (heading) level = Number(name[1])
      for (const c of node.children) visit(c, next, em)
      if (name === 'td' || name === 'th') add(' ')
      flush(next)
      level = outer
      if (heading && page.blocks.length > at) page.headings.push({ at, level: Number(name[1]), title: textOf(node).replace(/\s+/g, ' ').trim() })
      if ((name === 'p' || name === 'div') && events === before) {
        blank++
        events++
      }
      return
    }
    if (name === 'br') {
      if (level) gap = 'title'
      else if (text.trim() || pictures.length) flush(style)
      else {
        text = ''
        blank++
        events++
      }
      return
    }
    if (name === 'hr') {
      flush(style)
      events++
      push({ type: 'break' })
      return
    }
    if (name === 'img' || name === 'image' || name === 'svg') {
      const image = name === 'svg' ? find(node, 'image') : node
      const href = image?.attribs.src ?? image?.attribs['xlink:href'] ?? image?.attribs.href
      const found = image ? context.picture(href ?? '') : context.picture({ svg: DomUtils.getOuterHTML(node, { xmlMode: true }) })
      const alt = (image?.attribs.alt ?? '').trim()
      // 用图片代替的生僻字，alt 里写着是哪个字
      if ([...alt].length === 1 && found.width <= 300 && found.height <= 300) {
        page.seen.images--
        page.seen.characters += count(alt)
        write(alt)
        return
      }
      const at = added(() => write(OBJECT)) ?? [0, 0]
      pictures.push({ ...found, alt, at: at[0] })
      marks.push({ at, type: 'image', value: found.file })
      return
    }
    if (name === 'ruby') {
      ruby(node, (n) => visit(n, style, em))
      return
    }
    if (name === 'a' && node.attribs.href) {
      const label = textOf(node).trim()
      const looks = /\bnoteref\b/.test(type) || /^[[(（［【〔*＊†‡※]*(?:注|註)?\d{0,3}[\])）］】〕]*$/.test(label)
      const value = looks && label ? context.note(node.attribs.href, label, /\bnoteref\b/.test(type)) : null
      if (value !== null) {
        marks.push({ at: [text.length, text.length], type: 'note', value })
        page.seen.characters -= count(label)
        return
      }
    }
    const strong = em || EMPHASIS.has(name) || EMPHASIS_CLASS.test(node.attribs.class ?? '')
    for (const c of node.children) visit(c, style, strong)
    if (name === 'td' || name === 'th') add(' ')
  }

  survey(root, page.seen)
  for (const c of root.children) visit(c, 'body', false)
  flush('body')
  // 整页只有图：不管多大都算整页的插图，很小的除外
  const alone = page.blocks.every((b) => b.type !== 'text')
  for (const b of page.blocks) if (b.type === 'image') b.size = (b.width > 300 && b.height > 300) || (alone && Math.max(b.width, b.height) > 300) || (alone && !b.width) ? 'page' : 'small'
  page.types = `${page.types} ${childrenOf(root).map(typesOf).join(' ')}`.trim()
  return page
}

/** 拿掉几个占位的字，后面的位置往前挪 */
function take(text: string, marks: Mark[], drop: number[]): { text: string; marks: Mark[] } {
  if (!drop.length) return { text, marks }
  const move = (i: number) => i - drop.filter((d) => d < i).length
  return {
    text: [...text.split('')].filter((_, i) => !drop.includes(i)).join(''),
    marks: marks.filter((m) => !(m.type === 'image' && drop.includes(m.at[0]))).map((m) => ({ ...m, at: [move(m.at[0]), move(m.at[1])] as [number, number] })),
  }
}
/** 挨着的强调合成一条。标题本来就粗，不用记 */
function tidyMarks(marks: Mark[], style: TextStyle): Mark[] {
  const out: Mark[] = []
  const em = marks.filter((m) => m.type === 'em').sort((a, b) => a.at[0] - b.at[0])
  if (style !== 'heading')
    for (const m of em) {
      const last = out.at(-1)
      if (last && last.at[1] >= m.at[0]) last.at = [last.at[0], Math.max(last.at[1], m.at[1])]
      else out.push({ at: [...m.at], type: 'em' })
    }
  return [...out, ...marks.filter((m) => m.type !== 'em')].sort((a, b) => a.at[0] - b.at[0])
}
