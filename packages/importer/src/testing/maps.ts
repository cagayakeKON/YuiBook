import { zipSync } from 'fflate'

// ZIP 记录本地钟表时间。固定为原包的 09:00，并统一 Windows 和 Linux 的文件顺序。
const options = { level: 9, mtime: new Date(2020, 0, 1, 9) } as const
const ordered = (files: [string, Uint8Array][]) => files.toSorted(([a], [b]) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0))

/** 中文、韩语的编码表用不到：原文只支持日语和英语 */
const OTHERS = /^(?:Adobe-(?:CNS1|GB1|Korea1)|B5|CNS|ET|GB|HK|KSC|Uni(?:CNS|GB|KS))/
/** 少见的图片格式要用的解码器，和它们的版权说明 */
const DECODERS = /^(?:openjpeg\.wasm|jbig2\.wasm|LICENSE_(?:PDFJS_)?(?:OPENJPEG|JBIG2))$/
export const packDecoders = (files: [name: string, bytes: Uint8Array][]): Uint8Array<ArrayBuffer> =>
  zipSync(
    Object.fromEntries(
      ordered(files)
        .filter(([name]) => DECODERS.test(name))
        .map(([name, bytes]) => [name, new Uint8Array(bytes)]),
    ),
    options,
  )
/** 时间写死，同样的内容打出来一个字节也不差。版权说明（LICENSE）一起放进去 */
export const packMaps = (files: [name: string, bytes: Uint8Array][]): Uint8Array<ArrayBuffer> =>
  zipSync(
    Object.fromEntries(
      ordered(files)
        .filter(([name]) => !OTHERS.test(name))
        .map(([name, bytes]) => [name.replace(/\.bcmap$/, ''), new Uint8Array(bytes)]),
    ),
    options,
  )
