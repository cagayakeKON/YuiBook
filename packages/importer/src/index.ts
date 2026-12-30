import { readEpub } from './epub/index.ts'
import { decodeText, readTxt } from './txt.ts'
import { ImportProblem, type Manuscript } from './types.ts'
import { LIMITS, type Limits } from './zip.ts'

export { OBJECT } from './epub/page.ts'
export { PDF_DEFAULTS, type PdfOptions, type PdfReport, type PdfSource, samePdfOptions } from './pdf/types.ts'
export { decodeText, readTxt } from './txt.ts'
export * from './types.ts'
export { LIMITS, type Limits } from './zip.ts'

/** 规范允许 PDF 的开头前面有一点别的东西。正文里提到 %PDF 的 TXT 没有后面的结尾 */
const isPdf = (bytes: Uint8Array): boolean => {
  const text = (part: Uint8Array) => new TextDecoder('latin1').decode(part)
  const at = text(bytes.subarray(0, 1024)).indexOf('%PDF-')
  return at === 0 || (at > 0 && /startxref\s+\d+\s+%%EOF/.test(text(bytes.subarray(-2048))))
}

/** 看文件里的字节认格式，不看文件名 */
export function formatOf(bytes: Uint8Array): Manuscript['format'] | null {
  if (isPdf(bytes)) return 'pdf'
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 68))
  if (head.startsWith('PK\u0003\u0004')) return 'epub'
  if (head.startsWith('PK') || head.startsWith('\u001f\u008b') || head.startsWith('Rar!') || head.startsWith('7z') || head.startsWith('{\\rtf') || head.startsWith('\u00d0\u00cf\u0011\u00e0') || head.slice(60, 68) === 'BOOKMOBI') return null
  const utf16 = head.startsWith('\u00ff\u00fe') || head.startsWith('\u00fe\u00ff')
  return utf16 || !bytes.subarray(0, 4096).includes(0) ? 'txt' : null
}

/** 读 EPUB 和 TXT。PDF 要一页一页等，在 @yuibook/importer/pdf 里 */
export function readBook(bytes: Uint8Array<ArrayBuffer>, limits: Limits = LIMITS): Manuscript {
  if (bytes.byteLength > limits.file) throw new ImportProblem('tooBig', 'file')
  const format = formatOf(bytes)
  if (!format || format === 'pdf') throw new ImportProblem('format')
  return format === 'epub' ? readEpub(bytes, limits) : readTxt(decodeText(bytes))
}
