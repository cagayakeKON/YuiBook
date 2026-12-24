import { aacFrame, mp3Frame, openFrames, tagLength } from './frames.ts'
import { openMp4 } from './mp4.ts'
import { type Cutter, nameAt, read, unsupported } from './types.ts'
import { openWav } from './wav.ts'

export type { Cutter } from './types.ts'

/** 看内容认是哪种文件，不看名字。认不出来的报 align.format */
export async function openSound(file: Blob): Promise<Cutter> {
  const v = await read(file, 0, 12)
  if (nameAt(v, 4) === 'ftyp') return openMp4(file)
  if (nameAt(v, 0) === 'RIFF' && nameAt(v, 8) === 'WAVE') return openWav(file)
  const from = await tagLength(file)
  const first = await read(file, from, from + 16)
  if (first.byteLength >= 7 && aacFrame(first, 0)) return openFrames(file, from, aacFrame, 'audio/aac')
  if (from || (first.byteLength >= 4 && mp3Frame(first, 0))) return openFrames(file, from, mp3Frame, 'audio/mpeg')
  throw unsupported()
}

/** 只看切不切得开。MP3 只看开头，不用从头数到尾 */
export async function checkSound(file: Blob): Promise<boolean> {
  const from = await tagLength(file)
  const head = nameAt(await read(file, 0, 12), 0)
  const framed = from > 0 || (head !== 'RIFF' && nameAt(await read(file, 0, 12), 4) !== 'ftyp')
  try {
    await openSound(framed ? file.slice(0, from + (2 << 20)) : file)
    return true
  } catch (error) {
    // 损坏的目录可能让 DataView 越界。读取文件本身失败时保留原错误。
    if (error instanceof RangeError || (error instanceof Error && error.message === 'align.format')) return false
    throw error
  }
}
