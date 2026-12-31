import maps from '@yuibook/importer/cmaps.zip?url'
import decoders from '@yuibook/importer/decoders.zip?url'
import type { PdfReader } from '../engine/text/desk.ts'

/** 编码表和图片解码器不大，和应用放在一起。取不到就是没有联网，不是书的毛病 */
async function readPart(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const reply = await fetch(url)
  if (!reply.ok) throw new Error('worker.failed')
  return new Uint8Array(await reply.arrayBuffer())
}

/** 读 PDF 的代码有一兆多，第一次打开 PDF 时才载入。之后离线也能用 */
export const pdf = async (): Promise<PdfReader> => {
  const reader = await import('@yuibook/importer/pdf').catch((cause: unknown) => {
    throw new Error('worker.failed', { cause })
  })
  /** 缺了编码表或解码器，联网以后再来 */
  const waits = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work
    } catch (error) {
      throw error instanceof reader.PartMissing ? new Error('worker.failed', { cause: error }) : error
    }
  }
  return {
    arrange: reader.arrange,
    async read(bytes, progress) {
      const { source, cover } = await waits(reader.readPdf(bytes, { maps: () => readPart(maps), decoders: () => readPart(decoders), progress: (done, total) => progress?.({ done, total }) }))
      const { draw } = source
      return { source: draw ? { ...source, draw: (picture, page) => waits(draw(picture, page)) } : source, cover }
    },
  }
}
