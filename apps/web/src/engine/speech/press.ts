import type { Encode } from '../../platform/web/encode.ts'
import { readWave, tidy } from './wave.ts'

export interface Pressed {
  /** 对方给了几秒。钱按这个算，切掉的也算 */
  seconds: number
  /** 压好的声音。null 是坏的：几乎没有声音，或者短得不可能念完 */
  mp3: Uint8Array<ArrayBuffer> | null
}
export interface Press {
  /** least：再快也要念这么多秒 */
  press(sound: ArrayBuffer, type: string, least: number): Promise<Pressed>
}
/** 收到的声音切好、拉齐、压小 */
export const createPress = (open: () => Promise<Encode>): Press => {
  let encode: Promise<Encode> | null = null
  return {
    async press(sound, type, least) {
      const wave = readWave(sound, type)
      if (!wave) return { seconds: 0, mp3: null }
      const seconds = wave.samples.length / wave.rate
      const { samples, voiced } = tidy(wave)
      if (voiced < least) return { seconds, mp3: null }
      encode ??= open()
      return { seconds, mp3: (await encode)(samples, wave.rate) }
    },
  }
}
