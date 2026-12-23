import type { Line, Range } from '../types.ts'

/** 一串能比的“音”：日语是假名，英语是字母。写法不同、念起来一样的，要变成一样的 */
export interface Sounds {
  text: string
  /** 每个音是从原来的第几个字来的，由小到大 */
  from: number[]
}
/** 对齐录音时怎么比。原文和识别出来的字，都先变成音再比 */
export interface Listener {
  /** 连着这么多个音，全书只出现一次，就可以拿来定位 */
  anchor: number
  /** 这么长的句子，自己像就够了，不用看前后 */
  enough: number
  /** 先看一遍原文。识别出的人名，也按书里注的读法来读 */
  learn(lines: Line[]): void
  /** 原文的一句，导入时已经分好词了 */
  read(sentence: { text: string; words: readonly { at: Range; reading?: string | undefined }[] }): Sounds
  /** 识别出来的一段字 */
  hear(text: string): Sounds
}
