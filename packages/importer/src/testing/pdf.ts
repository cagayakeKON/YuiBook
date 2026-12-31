/** 用代码现做小的 PDF，测试用。仓库里不放真书，也不放别人的 PDF */
import { createHash } from 'node:crypto'
import { strToU8, zlibSync } from 'fflate'

/**
 * 字体都不内嵌，只写明文字怎么对应：
 * latin 是英语；across、down 是日语的横排和竖排，要靠编码表；mapped 自己带对应关系；bare 什么都没有，读出来是乱码。
 */
type Font = 'latin' | 'across' | 'down' | 'mapped' | 'bare'
export interface FakeText {
  text: string
  /** 从左上角量。横排是第一个字的左上角，转的时候绕着这个角转；竖排是这一列的正中和第一个字的上边 */
  x: number
  y: number
  size?: number
  font?: Font
  /** 顺时针转多少度 */
  turn?: number
  /** 字和字之间多空一点，英语两端对齐时用 */
  wordSpace?: number
  /** 写成看不见的字。扫描件识别出来的文字就是这样垫着的 */
  hidden?: boolean
}
type Rect = [x: number, y: number, width: number, height: number]
export interface FakePicture {
  /** 画在哪里：[左, 上, 宽, 高] */
  at: Rect
  /** 名字一样的是文件里的同一张图。不写就每张都不同 */
  name?: string
  /** 多少像素。上半是红的，下半是蓝的 */
  pixels?: [number, number]
  /** jpx、fax 是要用解码器的格式；bad 是解不开的 */
  kind?: 'jpx' | 'fax' | 'bad'
  /** 只露出这一块 */
  clip?: Rect
  /** 放在一层套着的画里 */
  nested?: boolean
  /** 盖在字的上面 */
  over?: boolean
}
export interface FakePdfPage {
  texts: FakeText[]
  pictures?: FakePicture[]
  /** 用线条画一幅画，不是图片 */
  sketch?: Rect
  /** 页面自己写着要转多少度才看 */
  rotate?: 0 | 90 | 180 | 270
  /** 内容写坏，这一页打不开 */
  broken?: boolean
}
export type FakeBookmark = [title: string, page: number, inside?: FakeBookmark[]]
export interface FakePdf {
  title?: string
  author?: string
  pages: FakePdfPage[]
  /** 纸的宽和高，单位是点。默认 A5 */
  paper?: [number, number]
  bookmarks?: FakeBookmark[]
  /** 要密码才能打开 */
  password?: string
  /** 能打开，但是写明不许复制文字 */
  noCopy?: boolean
}
export const PAPER: [number, number] = [420, 595]

const hex = (bytes: Iterable<number>) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const utf16 = (text: string) => hex(Array.from({ length: text.length }, (_, i) => [text.charCodeAt(i) >> 8, text.charCodeAt(i) & 255]).flat())
const wide = (text: string) => `<feff${utf16(text)}>`
/** Windows 的西文编码里，弯引号和破折号的位置和 Unicode 不一样 */
const CURLY: Record<string, number> = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '…': 0x85 }
/** 没有对应关系时，只看得到字形的号码，和文字没有关系 */
const glyphs = (text: string) => Array.from(text, (c) => String.fromCharCode(0x400 + (c.charCodeAt(0) % 0x1800))).join('')
const encode = (text: string, font: Font) => (font === 'latin' ? hex([...text].map((c) => CURLY[c] ?? c.charCodeAt(0))) : utf16(font === 'bare' ? glyphs(text) : text))

/** 48×64 的样图，上半红、下半蓝。用 Pillow 做的，这里没有现成的办法编码 */
const JPX =
  'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAQAAAADAAAwcHAAAAAAAPY29scgEAAAAAABAAAAFCanAyY/9P/1EALwAAAAAAMAAAAEAAAAAAAAAAAAAAADAAAABAAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS4y/5AACgAAAAAAuwAB/5PPtBQDtZtgf8+0FAiM5FB/z7QYBm5wEJR/o+0EAAB/yTuAo+0FAAmoAHF/o+0HAA8h/hlMSneAo+0HAAxx9hlMUZ+j7QsAA4K1+nkp4bHI5F+Ao+0LAADSrfp5KeGxx9uro+0PAFIqTkfhsxz+kAZdb1N8EYCj7REAUuavo/DZjn9IAy63qb4I/3+j7Q0Atzgqj2zzX6gGEhL/f4Cj7Q0AtyKqT2zzX6gGEhL/f//Z'
/** 同样大小的传真格式：上半黑，下半白 */
const FAX = '/////yagyf/////////4AIAI'
const decode64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** 每个字对应自己的编号：pdf.js 认字只看这张表 */
const TO_UNICODE = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange 1 beginbfrange <0000> <ffff> <0000> endbfrange endcmap end end'

/** 旧的 40 位加密。只写“要密码”和“不许复制”的标记，测试里读到标记就停了，正文没有真的加密 */
function lock(password: string, id: Uint8Array, copy: boolean): string {
  const PAD = Uint8Array.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a'.match(/../g) ?? [], (b) => Number.parseInt(b, 16))
  const pad = (text: string) => new Uint8Array([...strToU8(text), ...PAD]).subarray(0, 32)
  const md5 = (...parts: Uint8Array[]) => new Uint8Array(parts.reduce((h, p) => h.update(p), createHash('md5')).digest())
  const rc4 = (key: Uint8Array, data: Uint8Array) => {
    const s = Array.from({ length: 256 }, (_, i) => i)
    const swap = (a: number, b: number) => {
      ;[s[a], s[b]] = [s[b] as number, s[a] as number]
    }
    let [i, j] = [0, 0]
    for (; i < 256; i++) {
      j = (j + (s[i] ?? 0) + (key[i % key.length] ?? 0)) & 255
      swap(i, j)
    }
    ;[i, j] = [0, 0]
    return data.map((b) => {
      i = (i + 1) & 255
      j = (j + (s[i] ?? 0)) & 255
      swap(i, j)
      return b ^ (s[((s[i] ?? 0) + (s[j] ?? 0)) & 255] ?? 0)
    })
  }
  const allowed = copy ? -4 : -20
  const owner = rc4(md5(pad('owner')).subarray(0, 5), pad(password))
  const key = md5(pad(password), owner, new Uint8Array(new Int32Array([allowed]).buffer), id).subarray(0, 5)
  return `<< /Filter /Standard /V 1 /R 2 /O <${hex(owner)}> /U <${hex(rc4(key, PAD))}> /P ${allowed} >>`
}

export function makePdf({ title, author, pages, paper: [width, height] = PAPER, bookmarks = [], password, noCopy }: FakePdf): Uint8Array<ArrayBuffer> {
  const objects: (string | Uint8Array)[] = []
  const add = (body: string | Uint8Array) => objects.push(body)
  const stream = (data: Uint8Array | string, dictionary = '', filter = 'FlateDecode') => {
    const plain = typeof data === 'string' ? strToU8(data) : data
    const packed = filter === 'FlateDecode' ? zlibSync(plain) : plain
    const [head, tail] = [strToU8(`<< /Length ${packed.length} /Filter /${filter} ${dictionary}>>\nstream\n`), strToU8('\nendstream')]
    const out = new Uint8Array(head.length + packed.length + tail.length)
    out.set(head)
    out.set(packed, head.length)
    out.set(tail, head.length + packed.length)
    return add(out)
  }
  // 一号是总目录，二号是页的清单，最后再填
  add('')
  add('')
  const cid = (ordering: string) => add(`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Sample /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 0 >> /DW 1000 /FontDescriptor ${descriptor} 0 R >>`)
  const descriptor = add('<< /Type /FontDescriptor /FontName /Sample /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>')
  const [japan, own] = [cid('Japan1'), cid('Identity')]
  const composite = (encoding: string, inside: number, more = '') => add(`<< /Type /Font /Subtype /Type0 /BaseFont /Sample /Encoding /${encoding} /DescendantFonts [${inside} 0 R] ${more}>>`)
  const fonts: Record<Font, number> = {
    latin: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    across: composite('UniJIS-UTF16-H', japan),
    down: composite('UniJIS-UTF16-V', japan),
    mapped: composite('Identity-H', own, `/ToUnicode ${stream(TO_UNICODE)} 0 R `),
    bare: composite('Identity-H', own),
  }
  const known = new Map<string, number>()
  const imageOf = ({ name, pixels: [w, h] = [48, 64], kind }: FakePicture): number => {
    const old = name === undefined ? undefined : known.get(name)
    if (old) return old
    const size = (a: number, b: number) => `/Type /XObject /Subtype /Image /Width ${a} /Height ${b} `
    const rgb = '/ColorSpace /DeviceRGB /BitsPerComponent 8 '
    const made =
      kind === 'jpx'
        ? stream(decode64(JPX), size(48, 64) + rgb, 'JPXDecode')
        : kind === 'fax'
          ? stream(decode64(FAX), `${size(48, 64)}/ColorSpace /DeviceGray /BitsPerComponent 1 /DecodeParms << /K -1 /Columns 48 /Rows 64 >> `, 'CCITTFaxDecode')
          : kind === 'bad'
            ? stream(new Uint8Array(20), size(w, h) + rgb, 'JPXDecode')
            : stream(
                Uint8Array.from({ length: w * h * 3 }, (_, i) => (i % 3 === (i < Math.floor(h / 2) * w * 3 ? 0 : 2) ? 220 : 30)),
                size(w, h) + rgb,
              )
    if (name !== undefined) known.set(name, made)
    return made
  }
  const fontList = `/Font << ${Object.entries(fonts)
    .map(([name, n]) => `/${name} ${n} 0 R`)
    .join(' ')} >>`
  const numbers = pages.map(({ texts, pictures = [], sketch, rotate = 0, broken }) => {
    const forms: [string, number][] = []
    const place = ([x, y, w, h]: Rect) => `${w} 0 0 ${h} ${x} ${height - y - h} cm`
    const shown = pictures.map((p, i) => {
      const image = imageOf(p)
      const clip = p.clip ? `${p.clip[0]} ${height - p.clip[1] - p.clip[3]} ${p.clip[2]} ${p.clip[3]} re W n ` : ''
      if (!p.nested) {
        forms.push([`Picture${i}`, image])
        return { over: p.over, draw: `q ${clip}${place(p.at)} /Picture${i} Do Q` }
      }
      // 里面缩小一半、挪开一点画，外面再放回来
      const form = stream(`q ${place(p.at)} /Inside Do Q`, `/Type /XObject /Subtype /Form /BBox [0 0 ${width} ${height}] /Matrix [0.5 0 0 0.5 10 20] /Resources << /XObject << /Inside ${image} 0 R >> >> `)
      forms.push([`Picture${i}`, form])
      return { over: p.over, draw: `q ${clip}2 0 0 2 -20 -40 cm /Picture${i} Do Q` }
    })
    const draw = texts.map(({ text, x, y, size = 10, font = /^[\u0020-\u024f\u2000-\u206f]*$/.test(text) ? 'latin' : 'mapped', turn = 0, wordSpace = 0, hidden }) => {
      const angle = (-turn * Math.PI) / 180
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)].map((n) => n.toFixed(5))
      const down = font === 'down' ? 0 : size * 0.88
      const matrix = `${cos} ${sin} ${-Number(sin)} ${cos} ${x + down * Number(sin)} ${height - y - down * Number(cos)}`
      return `BT /${font} ${size} Tf ${wordSpace} Tw ${hidden ? 3 : 0} Tr ${matrix} Tm <${encode(text, font)}> Tj ET`
    })
    draw.unshift(...shown.flatMap((s) => (s.over ? [] : [s.draw])))
    draw.push(...shown.flatMap((s) => (s.over ? [s.draw] : [])))
    if (sketch) {
      // 绕着圈画一百多条线
      const [x, y, w, h] = sketch
      const points = Array.from({ length: 160 }, (_, i) => [x + w * (0.5 + 0.5 * Math.cos(i * 2.4)), height - y - h * (0.5 + 0.5 * Math.sin(i * 2.4))].map((n) => n.toFixed(2)).join(' '))
      draw.push(
        `${points[0]} m ${points
          .slice(1)
          .map((p) => `${p} l`)
          .join(' ')} S`,
      )
    }
    const resources = `<< ${fontList} /XObject << ${forms.map(([name, n]) => `/${name} ${n} 0 R`).join(' ')} >> >>`
    const content = broken ? '999 0 R' : `${stream(draw.join('\n'))} 0 R`
    return add(broken ? '<< /Type /Pages /Kids 7 /Count 1 >>' : `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Rotate ${rotate} /Resources ${resources} /Contents ${content} >>`)
  })
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${numbers.map((n) => `${n} 0 R`).join(' ')}] >>`
  const chain = (list: FakeBookmark[], parent: number): { first: number; last: number } => {
    const ids = list.map(() => add(''))
    list.forEach(([name, page, inside = []], i) => {
      const own = ids[i] as number
      const below = inside.length ? chain(inside, own) : null
      const links = [below && `/First ${below.first} 0 R /Last ${below.last} 0 R /Count ${inside.length}`, i > 0 && `/Prev ${ids[i - 1]} 0 R`, i < ids.length - 1 && `/Next ${ids[i + 1]} 0 R`].filter(Boolean)
      objects[own - 1] = `<< /Title ${wide(name)} /Parent ${parent} 0 R /Dest [${numbers[page] ?? 999} 0 R /Fit] ${links.join(' ')} >>`
    })
    return { first: ids[0] as number, last: ids.at(-1) as number }
  }
  let outlines = ''
  if (bookmarks.length) {
    const root = add('')
    const { first, last } = chain(bookmarks, root)
    objects[root - 1] = `<< /Type /Outlines /First ${first} 0 R /Last ${last} 0 R /Count ${bookmarks.length} >>`
    outlines = `/Outlines ${root} 0 R `
  }
  objects[0] = `<< /Type /Catalog /Pages 2 0 R ${outlines}>>`
  const info = add(`<< ${title === undefined ? '' : `/Title ${wide(title)} `}${author === undefined ? '' : `/Author ${wide(author)} `}>>`)
  const id = new Uint8Array(16).fill(7)
  const secret = password !== undefined || noCopy ? add(lock(password ?? '', id, !noCopy)) : null

  const parts: Uint8Array[] = [strToU8('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n', true)]
  let at = parts[0]?.length ?? 0
  const push = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? strToU8(part) : part
    parts.push(bytes)
    at += bytes.length
  }
  const offsets = objects.map((body, i) => {
    const from = at
    push(`${i + 1} 0 obj\n`)
    push(body)
    push('\nendobj\n')
    return from
  })
  const table = at
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`)
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R /ID [<${hex(id)}> <${hex(id)}>] ${secret ? `/Encrypt ${secret} 0 R ` : ''}>>\nstartxref\n${table}\n%%EOF\n`)
  const out = new Uint8Array(at)
  let to = 0
  for (const part of parts) {
    out.set(part, to)
    to += part.length
  }
  return out
}

/** Helvetica 每个字母有多宽，从空格排到 ~ */
const HELVETICA =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'
    .split(' ')
    .map(Number)
const widthOf = (text: string, size: number) => [...text].reduce((n, c) => n + (HELVETICA[c.charCodeAt(0) - 32] ?? ({ '—': 1000, '…': 1000, '–': 556 }[c] || 333)), 0) * (size / 1000)
/** 英语一行一行摆好，词之间拉开，让每一行都到右边。最后一行不拉 */
export function justify(list: string[], { x = 50, y = 60, width = 300, size = 10, pitch = 14, indent = 0, last = false } = {}): FakeText[] {
  return list.map((text, i) => {
    const from = i === 0 ? indent : 0
    const spaces = text.split(' ').length - 1
    const wordSpace = i === list.length - 1 && !last ? 0 : (width - from - widthOf(text, size)) / (spaces || 1)
    return { text, x: x + from, y: y + i * pitch, size, font: 'latin', wordSpace }
  })
}

export interface Typeset {
  /** 每一项是一段。开头的全角空格是段首缩进；heading 用大一号的字，另起一页 */
  paragraphs: (string | { heading: string; size?: number })[]
  /** 每行几个字，每页几行 */
  letters?: number
  lines?: number
  vertical?: boolean
  size?: number
  font?: Font
  /** 每一页印在上边的字，{n} 换成页码 */
  header?: string
  footer?: string
  /** 第一页的页码 */
  from?: number
}
/** 像印书那样按字数折行、按行数换页。只排全角字 */
export function typeset({ paragraphs, letters = 24, lines = 16, vertical = false, size = 10, font = vertical ? 'down' : 'mapped', header, footer, from = 1 }: Typeset): FakePdfPage[] {
  const pages: FakePdfPage[] = []
  const [left, top, pitch] = [60, 70, size * 1.8]
  let line = 0
  const open = () => {
    const n = String(from + pages.length)
    const texts: FakeText[] = []
    if (header) texts.push({ text: header.replace('{n}', n), x: left, y: 30, size: 7 })
    if (footer) texts.push({ text: footer.replace('{n}', n), x: 200, y: 560, size: 7 })
    pages.push({ texts })
    line = 0
  }
  const put = (text: string, big = size) => {
    if (!pages.length || line >= lines) open()
    const across = line * pitch
    pages.at(-1)?.texts.push(vertical ? { text, x: PAPER[0] - left - across, y: top, size: big, font } : { text, x: left, y: top + across, size: big, font })
    line++
  }
  for (const p of paragraphs) {
    if (typeof p !== 'string') {
      if (line) open()
      put(p.heading, p.size ?? size * 1.5)
      line += 2
      continue
    }
    for (let i = 0; i < p.length; ) {
      // 句号、逗号不放在一行的开头
      const end = /[、。」』]/.test(p[i + letters] ?? '') ? letters + 1 : letters
      const text = p.slice(i, i + end)
      // 段首的空格是空出来的位置，不是画上去的字
      const indent = i === 0 ? (/^\u3000*/.exec(text)?.[0].length ?? 0) : 0
      put(text.slice(indent))
      const last = pages.at(-1)?.texts.at(-1)
      if (last && vertical) last.y += indent * size
      else if (last) last.x += indent * size
      i += end
    }
  }
  return pages
}
