/// <reference path="./pdfjs.d.ts" />
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * pdf.js 平常自己再开一个后台线程。导入时已经在后台线程里，就地运行，取消时关掉这一个线程就干净了。
 * 它的后台部分一载入就想接管所在线程的消息，那样会打断应用自己的消息。
 * 它靠有没有 window 判断，所以载入时先放一个，载入完就拿掉。
 */
async function load(): Promise<typeof pdfjs> {
  const scope = globalThis as { window?: unknown; pdfjsWorker?: unknown }
  if (scope.pdfjsWorker) return pdfjs
  const bare = !('window' in scope)
  if (bare) scope.window = globalThis
  try {
    const { WorkerMessageHandler } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    scope.pdfjsWorker = { WorkerMessageHandler }
  } finally {
    if (bare) delete scope.window
  }
  return pdfjs
}
let ready: Promise<typeof pdfjs> | undefined
export const engine = (): Promise<typeof pdfjs> => {
  ready ??= load()
  return ready
}
