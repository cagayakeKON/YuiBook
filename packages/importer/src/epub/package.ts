import type { Document, Element } from 'domhandler'
import { childrenOf, decodeMarkup, find, findAll, parseXml, textOf, tidy } from '../markup.ts'
import { ImportProblem } from '../types.ts'
import { resolve, type Zip } from '../zip.ts'

export interface Item {
  path: string
  type: string
  properties: string[]
}
/** EPUB 的“清单文件”里写的东西 */
export interface Package {
  title: string
  authors: string[]
  language: string | null
  /** 阅读顺序。linear 是 false 的不在正文的顺序里 */
  spine: { path: string; linear: boolean }[]
  nav: string | null
  ncx: string | null
  /** 封面的图片，或者封面那一页 */
  cover: { image: string | null; page: string | null }
}

const readXml = (zip: Zip, name: string): Document | null => {
  const bytes = zip.read(name)
  return bytes ? parseXml(decodeMarkup(bytes)) : null
}

/** 只打乱了字体的很常见，字体本来就不用。别的内容加了密，就是有版权保护 */
const FONT_ONLY = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']
function checkProtection(zip: Zip): void {
  const doc = readXml(zip, 'META-INF/encryption.xml')
  if (!doc) return
  for (const data of findAll(doc, 'encrypteddata')) {
    const method = find(data, 'encryptionmethod')?.attribs.Algorithm ?? ''
    const target = find(data, 'cipherreference')?.attribs.URI ?? ''
    if (!FONT_ONLY.includes(method) && !/\.(otf|ttf|ttc|woff2?|dfont)$/i.test(target)) throw new ImportProblem('drm')
  }
}

export function readPackage(zip: Zip): Package {
  checkProtection(zip)
  const container = readXml(zip, 'META-INF/container.xml')
  const said = container && findAll(container, 'rootfile').find((r) => !r.attribs['media-type'] || r.attribs['media-type'].includes('oebps'))?.attribs['full-path']
  const path = (said && zip.find(said)) ?? zip.names.find((n) => /\.opf$/i.test(n))
  const doc = path ? readXml(zip, path) : null
  if (!path || !doc) throw new ImportProblem('broken', 'package')

  const local = (href: string | undefined) => {
    const to = href === undefined ? null : resolve(path, href)
    return to && zip.find(to.path)
  }
  const items = new Map<string, Item>()
  for (const e of findAll(doc, 'item')) {
    const at = local(e.attribs.href)
    if (at && e.attribs.id) items.set(e.attribs.id, { path: at, type: e.attribs['media-type'] ?? '', properties: (e.attribs.properties ?? '').split(/\s+/) })
  }
  const all = [...items.values()]
  const meta = find(doc, 'metadata')
  const metas = meta ? findAll(meta, 'meta') : []
  const refined = (e: Element, property: string) => metas.find((m) => e.attribs.id && m.attribs.refines === `#${e.attribs.id}` && m.attribs.property === property)
  const texts = (name: string) => (meta ? findAll(meta, name).map((e) => ({ e, text: tidy(textOf(e)) })) : []).filter((x) => x.text)

  const titles = texts('title')
  const main = titles.find(({ e }) => tidy(refined(e, 'title-type') ? textOf(refined(e, 'title-type') as Element) : '') === 'main') ?? titles[0]
  const people = texts('creator').map(({ e, text }) => {
    const role = refined(e, 'role')
    return { text, role: role ? tidy(textOf(role)) : (e.attribs['opf:role'] ?? '') }
  })
  const writers = people.filter((p) => !p.role || p.role === 'aut')

  const spineTag = find(doc, 'spine')
  const spine = new Map<string, { path: string; linear: boolean }>()
  for (const ref of spineTag ? childrenOf(spineTag, 'itemref') : []) {
    const item = items.get(ref.attribs.idref ?? '')
    // 同一页出现两次时只算一次；直接放进来的图片不是页面
    if (item && !spine.has(item.path) && !item.type.startsWith('image/')) spine.set(item.path, { path: item.path, linear: ref.attribs.linear !== 'no' })
  }
  if (!spine.size) throw new ImportProblem('broken', 'spine')

  // <meta name="cover"> 按规定写编号，也有写成文件名的
  const named = metas.find((m) => m.attribs.name?.toLowerCase() === 'cover')?.attribs.content ?? ''
  const coverItem = all.find((i) => i.properties.includes('cover-image')) ?? items.get(named) ?? all.find((i) => named && i.path.endsWith(`/${named}`))
  const guide = findAll(doc, 'reference').find((r) => r.attribs.type?.toLowerCase() === 'cover')
  return {
    title: main?.text ?? '',
    authors: (writers.length ? writers : people).map((p) => p.text),
    language: texts('language')[0]?.text.toLowerCase() ?? null,
    spine: [...spine.values()],
    nav: all.find((i) => i.properties.includes('nav'))?.path ?? null,
    ncx: items.get(spineTag?.attribs.toc ?? '')?.path ?? all.find((i) => i.type === 'application/x-dtbncx+xml' || /\.ncx$/i.test(i.path))?.path ?? null,
    cover: { image: coverItem?.type.startsWith('image/') ? coverItem.path : null, page: local(guide?.attribs.href) ?? null },
  }
}
