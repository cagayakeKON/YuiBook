import { readEpub } from './epub/index.ts'
import { decodeText, readTxt } from './txt.ts'
import { ImportProblem, type Manuscript } from './types.ts'
import { LIMITS, type Limits } from './zip.ts'

export { OBJECT } from './epub/page.ts'
export { decodeText, readTxt } from './txt.ts'
export * from './types.ts'
export { LIMITS, type Limits } from './zip.ts'

/** 看开头的几个字节认格式，不看文件名 */
export function formatOf(bytes: Uint8Array): 'epub' | 'txt' | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 68))
  if (head.startsWith('PK\u0003\u0004')) return 'epub'
  if (head.startsWith('PK') || head.startsWith('%PDF') || head.startsWith('\u001f\u008b') || head.startsWith('Rar!') || head.startsWith('7z') || head.startsWith('{\\rtf') || head.startsWith('\u00d0\u00cf\u0011\u00e0') || head.slice(60, 68) === 'BOOKMOBI') return null
  const utf16 = head.startsWith('\u00ff\u00fe') || head.startsWith('\u00fe\u00ff')
  return utf16 || !bytes.subarray(0, 4096).includes(0) ? 'txt' : null
}

export function readBook(bytes: Uint8Array<ArrayBuffer>, limits: Limits = LIMITS): Manuscript {
  if (bytes.byteLength > limits.file) throw new ImportProblem('tooBig', 'file')
  const format = formatOf(bytes)
  if (!format) throw new ImportProblem('format')
  return format === 'epub' ? readEpub(bytes, limits) : readTxt(decodeText(bytes))
}
