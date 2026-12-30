/** 读 PDF 时能改的三件事。和目录一起存，中断后按同样的办法接着做 */
export interface PdfOptions {
  /** 正文往哪边排。auto 是一页一页自己认 */
  direction: 'auto' | 'horizontal' | 'vertical'
  /** 去掉页眉、页脚和页码 */
  margins: boolean
  /** 把印成一行一行的字接回一段。关掉时每一行自己是一段 */
  reflow: boolean
}
export const PDF_DEFAULTS: PdfOptions = { direction: 'auto', margins: true, reflow: true }
export const samePdfOptions = (a: PdfOptions = PDF_DEFAULTS, b: PdfOptions = PDF_DEFAULTS): boolean => a.direction === b.direction && a.margins === b.margins && a.reflow === b.reflow

/** 连着画出来的一截字。位置从这一页的左上角量起，单位是 PDF 的点 */
export interface Piece {
  text: string
  x: number
  y: number
  w: number
  h: number
  size: number
  /** 一个接一个往右画，还是往下画 */
  flow: 'across' | 'down'
}
export interface PdfPage {
  width: number
  height: number
  pieces: Piece[]
  /** 斜着、倒着印的字，例如水印。不进正文 */
  tilted: string[]
  /** 认不出是什么字、只好丢掉的有几个 */
  unknown: number
  /** 日语和英语的书里不该有的文字，多半是对应关系错了。留着，只用来提醒 */
  foreign: number
  /** 一共有几个字，认不出的也算 */
  letters: number
  /** 这一页打不开 */
  failed?: boolean
}
/** 文件自带的目录里的一条 */
export interface Bookmark {
  title: string
  depth: number
  /** 第几页，从 0 开始 */
  page: number
  /** 离这一页上边多远。没写就是从头 */
  y: number | null
}
/** 从文件里取出来的全部东西。怎么排成段落和章，换了选项可以重新算，不用再读文件 */
export interface PdfSource {
  pages: PdfPage[]
  title: string
  authors: string[]
  language: string | null
  bookmarks: Bookmark[]
}

/** 读得怎么样，预览时告诉用户 */
export interface PdfReport {
  pages: number
  options: PdfOptions
  /** 大部分页是横排还是竖排 */
  direction: 'horizontal' | 'vertical'
  /** 去掉了几处页眉、页脚和页码 */
  removed: number
  /** 从 1 开始数的页码。mixed：不少页的方向和其他页不一样；blank：没有文字；garbled：文字像乱码；failed：打不开 */
  mixed: number[]
  blank: number[]
  garbled: number[]
  failed: number[]
}
