/** 用代码现做小的 EPUB，测试用。仓库里不放真书 */
import { strToU8, zipSync } from 'fflate'

export interface FakePage {
  /** 文件名，默认按顺序 p1.xhtml、p2.xhtml */
  name?: string
  /** body 里面的内容 */
  body: string
  /** body 标签上的属性 */
  attributes?: string
  linear?: boolean
  /** 不用默认的外壳，直接写整个文件 */
  raw?: string | Uint8Array
}
export interface FakeBook {
  title?: string
  author?: string
  /** 空字符串表示不写 */
  language?: string
  pages: (FakePage | string)[]
  /** EPUB 3 的目录：[标题, 指向哪里]，第三项是下一层 */
  nav?: TocItem[] | null
  /** EPUB 2 的目录 */
  ncx?: TocItem[]
  /** 图片的文件名 → 内容 */
  images?: Record<string, Uint8Array>
  /** 清单里另外加的内容 */
  metadata?: string
  coverImage?: string
  /** 压缩包里另外加的文件，或者覆盖上面做好的 */
  files?: Record<string, Uint8Array | string>
}
export type TocItem = [title: string, href: string, inside?: TocItem[]]

const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
/** 只有文件头是真的，够认出大小。要能显示的图用 svg */
export const fakePng = (width: number, height: number): Uint8Array => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...u32(width), ...u32(height), 8, 2, 0, 0, 0])
export const drawing = (width: number, height: number, color = '#8aa'): Uint8Array => strToU8(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/></svg>`)

const typeOf = (name: string) => (name.endsWith('.svg') ? 'image/svg+xml' : name.endsWith('.jpg') ? 'image/jpeg' : 'image/png')
const page = (body: string, attributes = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title><style>p{color:red}</style></head><body ${attributes}>${body}</body></html>`

export function makeEpub(book: FakeBook): Uint8Array<ArrayBuffer> {
  const pages = book.pages.map((p, i) => ({ name: `p${i + 1}.xhtml`, ...(typeof p === 'string' ? { body: p } : p) }))
  const files: Record<string, Uint8Array> = { mimetype: strToU8('application/epub+zip') }
  const put = (name: string, data: Uint8Array | string) => {
    files[name] = typeof data === 'string' ? strToU8(data) : data
  }
  put('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const items = pages.map((p, i) => `<item id="p${i + 1}" href="${encodeURI(p.name)}" media-type="application/xhtml+xml"/>`)
  for (const p of pages) put(`OPS/${p.name}`, p.raw ?? page(p.body, p.attributes))
  for (const [name, data] of Object.entries(book.images ?? {})) {
    put(`OPS/${name}`, data)
    items.push(`<item id="img-${name}" href="${name}" media-type="${typeOf(name)}"${book.coverImage === name ? ' properties="cover-image"' : ''}/>`)
  }
  if (book.nav) {
    const list = (toc: TocItem[]): string => `<ol>${toc.map(([title, href, inside]) => `<li><a href="${href}">${title}</a>${inside ? list(inside) : ''}</li>`).join('')}</ol>`
    put('OPS/nav.xhtml', page(`<nav epub:type="landmarks"><ol><li><a href="p1.xhtml">Start</a></li></ol></nav><nav epub:type="toc"><h1>目录</h1>${list(book.nav)}</nav>`))
    items.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
  }
  if (book.ncx) {
    const points = (toc: TocItem[]): string => toc.map(([title, href, inside]) => `<navPoint><navLabel><text>${title}</text></navLabel><content src="${href}"/>${inside ? points(inside) : ''}</navPoint>`).join('')
    put('OPS/toc.ncx', `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${points(book.ncx)}</navMap></ncx>`)
    items.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>')
  }
  const meta = [`<dc:title>${book.title ?? '测试书'}</dc:title>`, `<dc:creator id="a">${book.author ?? '某人'}</dc:creator>`, book.language === '' ? '' : `<dc:language>${book.language ?? 'ja'}</dc:language>`, book.metadata ?? ''].join('')
  const spine = pages.map((p, i) => `<itemref idref="p${i + 1}"${p.linear === false ? ' linear="no"' : ''}/>`).join('')
  put(
    'OPS/book.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">${meta}</metadata><manifest>${items.join('')}</manifest><spine${book.ncx ? ' toc="ncx"' : ''}>${spine}</spine></package>`,
  )
  for (const [name, data] of Object.entries(book.files ?? {})) put(name, data)
  // 时间写死，同样的内容做出来的文件一个字节也不差
  return zipSync(files, { mtime: '2020-01-01' })
}

/** 凑字数用的一段日语正文，每段都写完整 */
export const filler = (paragraphs: number, line = '雨が降っていた。私は窓のそばで本を読んでいた。'): string => `<p>\u3000${line}</p>`.repeat(paragraphs)
