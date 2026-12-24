import { type ChildNode, type Document, type Element, isTag, isText, type ParentNode } from 'domhandler'
import { parseDocument } from 'htmlparser2'
import { decodeAs } from './decode.ts'

/** 按文件里写的编码读。没写就是 UTF-8 */
export function decodeMarkup(bytes: Uint8Array): string {
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : ''
  if (bom) return new TextDecoder(bom).decode(bytes)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  const said = /<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head)?.[1] ?? /<meta[^>]*charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8'
  return decodeAs(bytes, said, { fatal: false }) ?? new TextDecoder().decode(bytes)
}
/** 目录文件这类纯 XML */
export const parseXml = (text: string): Document => parseDocument(text, { xmlMode: true, decodeEntities: true })
/** 正文。能读 &nbsp;、没关好的标签，也认 <a id="x"/> 这种写法 */
export const parsePage = (text: string): Document => parseDocument(text, { recognizeSelfClosing: true, recognizeCDATA: true, decodeEntities: true })

/** 去掉前缀的名字：dc:title → title */
export const nameOf = (node: Element): string => node.name.slice(node.name.indexOf(':') + 1).toLowerCase()
export function* walk(node: ParentNode): Generator<Element> {
  for (const child of node.children) {
    if (!isTag(child)) continue
    yield child
    yield* walk(child)
  }
}
export const findAll = (node: ParentNode, name: string): Element[] => [...walk(node)].filter((e) => nameOf(e) === name)
export const find = (node: ParentNode, name: string): Element | undefined => {
  for (const e of walk(node)) if (nameOf(e) === name) return e
  return undefined
}
export const childrenOf = (node: ParentNode, name?: string): Element[] => node.children.filter((c): c is Element => isTag(c) && (!name || nameOf(c) === name))

/** 里面的文字。注音的假名不算 */
export function textOf(node: ChildNode): string {
  if (isText(node)) return node.data
  if (!isTag(node) || /^(rt|rp|rtc|script|style)$/.test(nameOf(node))) return 'children' in node && !isTag(node) ? node.children.map(textOf).join('') : ''
  return node.children.map(textOf).join('')
}
export const tidy = (text: string): string => text.replace(/[\s\u3000]+/g, (s) => (s.includes('\u3000') ? '\u3000' : ' ')).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')

/** 这一处是什么：epub:type、role 和 class 都看 */
export const typesOf = (e: Element): string => `${e.attribs['epub:type'] ?? ''} ${(e.attribs.role ?? '').replaceAll('doc-', '')}`.trim().toLowerCase()
