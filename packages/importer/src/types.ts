/** 读成书稿。EPUB、PDF 和 TXT 先变成同一种格式，后面的步骤不关心原来是什么文件 */

/** 从第几个字符到第几个字符（不含） */
export type Range = [number, number]
/** 正文里带位置的东西：原书印的注音、强调、夹在字里的图、注释 */
export interface Mark {
  at: Range
  type: 'ruby' | 'em' | 'image' | 'note'
  /** 注音的假名、图片的文件名、注释的内容 */
  value?: string
}
export type TextStyle = 'body' | 'heading' | 'quote' | 'verse'
export interface TextBlock {
  type: 'text'
  style: TextStyle
  text: string
  marks: Mark[]
  /** 原书在段首空了一格 */
  indented: boolean
  /** PDF 里从第几页开始，从 1 数 */
  page?: number
}
export interface ImageBlock {
  type: 'image'
  /** 图片的编号，见 Manuscript.images。空的表示原书里找不到这张图 */
  file: string
  size: 'page' | 'small'
  width: number
  height: number
  alt: string
}
export type Block = TextBlock | ImageBlock | { type: 'break' }

/** 正文、前面的封面彩页、后面的版权页 */
export type ChapterKind = 'body' | 'front' | 'back'
export interface Chapter {
  title: string
  kind: ChapterKind
  blocks: Block[]
}
export interface BookImage {
  file: string
  type: string
  width: number
  height: number
  /** 用到时才解开。PDF 的插图要现画，得等一下，画不出来是 null */
  read(): Uint8Array<ArrayBuffer> | Promise<Uint8Array<ArrayBuffer> | null>
}
/** 原文件里看得见的，和读出来的，数量应该一样 */
export interface Tally {
  source: number
  read: number
}
export interface Manuscript {
  format: 'epub' | 'txt' | 'pdf'
  title: string
  authors: string[]
  /** 文件里写的，可能没有或写错 */
  language: string | null
  /** 封面的图片编号 */
  cover: string | null
  chapters: Chapter[]
  images: BookImage[]
  /** 章节是怎么找到的 */
  outline: 'nav' | 'ncx' | 'printed' | 'headings' | 'titles' | 'files' | 'bookmarks' | 'pages'
  tally: { characters: Tally; ruby: Tally; images: Tally }
}

/** locked：要密码才能打开。scan：PDF 里没有能用的文字，多半是扫描件 */
export type ProblemCode = 'format' | 'broken' | 'drm' | 'pictures' | 'tooBig' | 'empty' | 'locked' | 'scan'
/** 不能导入的原因。画面按 code 找对应的文字 */
export class ImportProblem extends Error {
  readonly code: ProblemCode
  constructor(code: ProblemCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'ImportProblem'
    this.code = code
  }
}
