import maps from '@yuibook/importer/cmaps.zip?url'
import type { PdfReader } from '../engine/text/desk.ts'

/** 编码表不大，和应用放在一起。取不到就是没有联网，不是书的毛病 */
async function readMaps(): Promise<Uint8Array<ArrayBuffer>> {
  const reply = await fetch(maps)
  if (!reply.ok) throw new Error('worker.failed')
  return new Uint8Array(await reply.arrayBuffer())
}

/** 读 PDF 的代码有一兆多，第一次打开 PDF 时才载入。之后离线也能用 */
export const pdf = async (): Promise<PdfReader> => {
  const reader = await import('@yuibook/importer/pdf').catch((cause: unknown) => {
    throw new Error('worker.failed', { cause })
  })
  return {
    arrange: reader.arrange,
    async read(bytes, progress) {
      try {
        return await reader.readPdf(bytes, { maps: readMaps, progress: (done, total) => progress?.({ done, total }) })
      } catch (error) {
        throw error instanceof reader.MapsMissing ? new Error('worker.failed', { cause: error }) : error
      }
    },
  }
}
