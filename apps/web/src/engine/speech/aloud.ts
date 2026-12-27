import { background } from '../../errors.ts'
import type { Aloud, Clip } from '../playback.ts'
import { codeOf } from '../send.ts'
import type { Wanted } from './key.ts'
import type { Sounds } from './sounds.ts'

export interface AloudPorts {
  sounds: Pick<Sounds, 'ready' | 'find' | 'get' | 'played'>
  /** 念什么、用哪种声音。没有字的是 null */
  wanted(clip: Clip): Wanted | null
  /** 等到知道有没有密钥 */
  keyKnown(): Promise<boolean>
  /** 第一次要花钱以前问一次。答应过的马上是 ai；null 是关掉了，不念了 */
  agree(bookId: string | null): Promise<'ai' | null>
}
/** 先复用音频。缺少密钥、未同意或生成失败都停在原处。 */
export function createAloud({ sounds, wanted, keyKnown, agree }: AloudPorts) {
  /** 单句循环时，同一句不算好几次 */
  let last = ''
  const give = (w: Wanted, piece: Aloud): Aloud => {
    if (w.key !== last) void background(() => sounds.played(w), { area: 'usage', code: 'storage.usage', level: 'warning', recovering: true })
    last = w.key
    return piece
  }
  const look = async (w: Wanted): Promise<Aloud> => {
    try {
      const found = await sounds.find(w)
      if (found) return give(w, found)
      if (!(await keyKnown())) return { error: 'openrouter.key' }
      if ((await agree(w.bookId)) !== 'ai') return { error: null }
      return give(w, await sounds.get(w))
    } catch (error) {
      const code = codeOf(error)
      // 付费结果的补存弹窗已经显示，不能再给一次提示。
      return { error: code === 'storage.paid' ? null : code }
    }
  }
  return (clip: Clip, _alone: boolean): Aloud | Promise<Aloud> => {
    const w = wanted(clip)
    if (!w) return 'quiet'
    const now = sounds.ready(w)
    if (now) return give(w, now)
    // 启动以后也会从其他设备收到声音。即使没有密钥，也要先查这一句。
    return look(w)
  }
}
