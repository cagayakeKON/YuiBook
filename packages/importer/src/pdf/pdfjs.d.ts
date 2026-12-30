/** pdfjs-dist 没有给后台部分写类型。只用到把它交给前面那一半 */
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: object
}
