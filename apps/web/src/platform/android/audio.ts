import { isAndroidNative } from './bridge.ts'

export interface NativeTranscodeResult {
  outputPath: string
  uri?: string
  handle?: string
  sizeBytes: number
  durationMs: number
  mimeType: string
  segments?: { startMs: number; endMs: number }[]
  base64?: string
}

export interface NativeConcatOptions {
  space?: string
  aiJobId?: string
  itemIds?: string[]
  inputPaths?: string[]
  inputBase64?: string[]
  outputName?: string
  returnBase64?: boolean
}

export interface NativeAudioChunk {
  exists: boolean
  totalBytes?: number
  offset?: number
  readBytes?: number
  eof?: boolean
  base64?: string
}

export interface YuiBookAudioPlugin {
  concatAndCompress(options: NativeConcatOptions): Promise<NativeTranscodeResult>
  remuxVbrMp3(options: { space?: string; inputPath?: string; inputBase64?: string; outputName?: string }): Promise<NativeTranscodeResult>
  readAudioFileChunk(options: { space?: string; handle: string; offset: number; length: number }): Promise<NativeAudioChunk>
}

function audioPlugin(): YuiBookAudioPlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookAudio?: YuiBookAudioPlugin } } }).Capacitor?.Plugins?.YuiBookAudio ?? null
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const buf = new ArrayBuffer(bin.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const hasNativeAudioTranscoder = (): boolean => audioPlugin() !== null

export async function nativeConcatAndCompress(options: NativeConcatOptions): Promise<NativeTranscodeResult | null> {
  const p = audioPlugin()
  if (!p) return null
  return p.concatAndCompress(options)
}

export async function nativeRemuxVbrMp3(inputPath: string, outputName?: string, space = ''): Promise<NativeTranscodeResult | null> {
  const p = audioPlugin()
  if (!p) return null
  return p.remuxVbrMp3({ space, inputPath, outputName })
}

/** 有界分块读回原生音频转码产物（超过 16 MiB Base64 上限时仍可完整读回写入 soundTable） */
export async function nativeReadAudioBlob(space: string, handle: string, mimeType = 'audio/mp4'): Promise<Blob | null> {
  const p = audioPlugin()
  if (!p || !handle) return null
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  const chunkBytes = 512 * 1024
  for (;;) {
    const res = await p.readAudioFileChunk({ space, handle, offset, length: chunkBytes })
    if (!res?.exists) return null
    if (res.base64) chunks.push(base64ToBytes(res.base64))
    offset += res.readBytes ?? 0
    if (res.eof || !res.readBytes) break
  }
  return new Blob(chunks, { type: mimeType })
}
