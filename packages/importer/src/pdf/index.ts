/** 只有打开 PDF 时才载入这一份代码，见 apps/web/src/workers/book.ts */
export { arrange } from './arrange.ts'
export type { PdfCover } from './draw.ts'
export { PartMissing, type PdfTools, readPdf } from './extract.ts'
