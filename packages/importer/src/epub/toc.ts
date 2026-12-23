import { type Document, type Element, isTag } from 'domhandler'
import { childrenOf, find, findAll, nameOf, textOf, tidy, typesOf } from '../markup.ts'
import { resolve } from '../zip.ts'

/** 目录里的一条，指到哪一页的哪个位置 */
export interface TocEntry {
  title: string
  path: string
  id: string
  /** 第几层，最外面是 1 */
  depth: number
}

function entry(from: string, title: string, href: string | undefined, depth: number): TocEntry[] {
  const to = href ? resolve(from, href) : null
  return to && title ? [{ title, path: to.path, id: to.id, depth }] : []
}

/** EPUB 3 的导航文件 */
export function readNav(doc: Document, from: string): TocEntry[] {
  const navs = findAll(doc, 'nav')
  const nav = navs.find((n) => /\btoc\b/.test(typesOf(n))) ?? navs.find((n) => !typesOf(n))
  const read = (list: Element, depth: number): TocEntry[] =>
    childrenOf(list, 'li').flatMap((li) => {
      const label = li.children.filter(isTag).find((c) => nameOf(c) !== 'ol')
      const link = label && (nameOf(label) === 'a' ? label : find(label, 'a'))
      return [...(label ? entry(from, tidy(textOf(label)), link?.attribs.href, depth) : []), ...childrenOf(li, 'ol').flatMap((ol) => read(ol, depth + 1))]
    })
  const list = nav && find(nav, 'ol')
  return list ? read(list, 1) : []
}

/** EPUB 2 的 NCX */
export function readNcx(doc: Document, from: string): TocEntry[] {
  const read = (parent: Element, depth: number): TocEntry[] =>
    childrenOf(parent, 'navpoint').flatMap((point) => {
      const label = childrenOf(point, 'navlabel')[0]
      return [...entry(from, label ? tidy(textOf(label)) : '', childrenOf(point, 'content')[0]?.attribs.src, depth), ...read(point, depth + 1)]
    })
  const map = find(doc, 'navmap')
  return map ? read(map, 1) : []
}

/** 正文里印的目录页：大半是链接，而且指向好几个别的地方 */
export function readPrinted(doc: Document, from: string): TocEntry[] {
  const body = find(doc, 'body') ?? doc
  const links = findAll(body, 'a')
    .filter((a) => a.attribs.href)
    .flatMap((a) => entry(from, tidy(textOf(a)), a.attribs.href, 1))
    .filter((e) => e.path !== from && /\p{L}{2}|\p{N}/u.test(e.title))
  const length = (s: string) => s.replace(/\s/g, '').length
  const linked = links.reduce((n, e) => n + length(e.title), 0)
  const places = new Set(links.map((e) => `${e.path}#${e.id}`))
  return places.size >= 3 && linked >= length(body.children.map(textOf).join('')) / 2 ? links : []
}
