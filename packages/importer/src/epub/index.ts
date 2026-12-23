import type { Document, Element, ParentNode } from 'domhandler'
import { isTag } from 'domhandler'
import { decodeMarkup, find, nameOf, parsePage, parseXml, textOf, tidy, typesOf, walk } from '../markup.ts'
import { type PictureInfo, pictureInfo } from '../picture.ts'
import { type BookImage, ImportProblem, type Manuscript } from '../types.ts'
import { type Limits, openZip, resolve } from '../zip.ts'
import { assemble, flat, type Leaf } from './chapters.ts'
import { readPackage } from './package.ts'
import { OBJECT, type PictureRef, readPage } from './page.ts'
import { readNav, readNcx, readPrinted } from './toc.ts'

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }
const MISSING: PictureRef = { file: '', width: 0, height: 0 }

export function readEpub(bytes: Uint8Array<ArrayBuffer>, limits?: Limits): Manuscript {
  const zip = openZip(bytes, limits)
  const book = readPackage(zip)

  const docs = new Map<string, Document | null>()
  const docOf = (path: string) => {
    if (!docs.has(path)) {
      const raw = zip.read(path)
      docs.set(path, raw && parsePage(decodeMarkup(raw)))
    }
    return docs.get(path) ?? null
  }

  const images: BookImage[] = []
  const known = new Map<string, PictureRef>()
  const keep = (key: string, info: PictureInfo, read: () => Uint8Array<ArrayBuffer>): PictureRef => {
    const file = `i${String(images.length + 1).padStart(3, '0')}.${EXTENSION[info.type]}`
    images.push({ file, ...info, read })
    const ref = { file, width: info.width, height: info.height }
    known.set(key, ref)
    return ref
  }
  const picture = (from: string, source: string | { svg: string }): PictureRef => {
    if (typeof source !== 'string') {
      const svg = source.svg.includes('xmlns=') ? source.svg : source.svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
      const drawn = new TextEncoder().encode(svg)
      const info = pictureInfo(drawn)
      return known.get(svg) ?? (info ? keep(svg, info, () => drawn) : MISSING)
    }
    const to = resolve(from, source)
    const path = to && zip.find(to.path)
    if (!path) return MISSING
    const old = known.get(path)
    if (old) return old
    const info = pictureInfo(zip.read(path) ?? new Uint8Array())
    return info ? keep(path, info, () => zip.read(path) ?? new Uint8Array()) : MISSING
  }
  const note = (from: string, href: string, label: string, sure: boolean): string | null => {
    const to = resolve(from, href)
    const path = to && zip.find(to.path)
    const doc = path && to.id ? docOf(path) : null
    const target = doc && byId(doc, to?.id ?? '')
    if (!target) return null
    let block: Element = target
    while (!/^(?:aside|li|p|div|dd|dt|td|section|blockquote)$/.test(nameOf(block)) && block.parent && isTag(block.parent)) block = block.parent
    const text = tidy(textOf(block))
    const isNote = sure || /\b(?:footnote|endnote|rearnote)\b/.test(`${typesOf(target)} ${typesOf(block)}`) || text.startsWith(label)
    // 去掉注释开头的编号和最后的“返回”
    return isNote && text
      ? text
          .replace(label, (s, at: number) => (at === 0 ? '' : s))
          .replace(/^[\s.．:：]+|[\s↩↑⏎←]+$/g, '')
          .slice(0, 2000)
      : null
  }

  const leaves: Leaf[] = book.spine.flatMap(({ path, linear }) => {
    const doc = docOf(path)
    if (!doc) return []
    return [{ ...readPage(rootOf(doc), { picture: (source) => picture(path, source), note: (href, label, sure) => note(path, href, label, sure) }), path, linear }]
  })
  if (!leaves.length) throw new ImportProblem('broken', 'pages')

  const locate = <T extends { path: string }>(list: T[]) => list.flatMap((e) => (zip.find(e.path) ? [{ ...e, path: zip.find(e.path) as string }] : []))
  const nav = book.nav && docOf(book.nav)
  const ncx = book.ncx && zip.read(book.ncx)
  const early = book.spine.slice(0, Math.max(10, Math.ceil(book.spine.length / 4)))
  const printed = early.map(({ path }) => (docOf(path) ? readPrinted(docOf(path) as Document, path) : [])).find((l) => l.length) ?? []
  const { chapters, outline } = assemble(leaves, {
    nav: nav ? locate(readNav(nav, book.nav as string)) : [],
    ncx: ncx ? locate(readNcx(parseXml(decodeMarkup(ncx)), book.ncx as string)) : [],
    printed: locate(printed),
  })

  const blocks = chapters.flatMap((c) => c.blocks)
  const texts = blocks.filter((b) => b.type === 'text')
  const marks = texts.flatMap((b) => b.marks)
  const characters = texts.reduce((n, b) => n + flat(b.text.replaceAll(OBJECT, '')).length, 0)
  const seen = (key: 'characters' | 'ruby' | 'images') => leaves.reduce((n, l) => n + l.seen[key], 0)
  if (images.length >= 5 && characters < Math.min(2000, images.length * 40)) throw new ImportProblem('pictures')
  if (!characters) throw new ImportProblem(images.length ? 'pictures' : 'empty')

  const pageCover = book.cover.page ? firstPicture(docOf(book.cover.page)) : null
  const first = leaves[0]?.blocks
  const opening = first?.length === 1 && first[0]?.type === 'image' ? first[0].file : ''
  const root = zip.names[0] ?? ''
  const cover = (book.cover.image ? picture(root, `/${encodeURI(book.cover.image).replaceAll('#', '%23')}`).file : '') || (pageCover ? picture(book.cover.page ?? '', pageCover).file : '') || opening
  return {
    format: 'epub',
    title: book.title,
    authors: book.authors,
    language: book.language,
    cover: cover || null,
    chapters,
    images,
    outline,
    tally: {
      characters: { source: seen('characters'), read: characters },
      ruby: { source: seen('ruby'), read: marks.filter((m) => m.type === 'ruby').length },
      images: { source: seen('images'), read: blocks.filter((b) => b.type === 'image').length + marks.filter((m) => m.type === 'image').length },
    },
  }
}

const rootOf = (doc: Document): Element => (find(doc, 'body') ?? find(doc, 'html') ?? doc.children.find(isTag)) as Element
function byId(node: ParentNode, id: string): Element | null {
  for (const e of walk(node)) if (e.attribs.id === id || (e.name === 'a' && e.attribs.name === id)) return e
  return null
}
function firstPicture(doc: Document | null): string | null {
  const e = doc && (find(doc, 'img') ?? find(doc, 'image'))
  return e ? (e.attribs.src ?? e.attribs['xlink:href'] ?? e.attribs.href ?? null) : null
}
