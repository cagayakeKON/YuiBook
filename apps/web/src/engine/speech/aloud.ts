import { background } from '../../errors.ts'
import type { Aloud, Clip } from '../playback.ts'
import { codeOf } from '../send.ts'
import type { Wanted } from './key.ts'
import { isOwnFault, type Sounds } from './sounds.ts'

const REFUSED = 3
export interface AloudPorts {
  sounds: Pick<Sounds, 'ready' | 'find' | 'get' | 'played'>
  /** 念什么、用哪种声音。没有字的是 null */
  wanted(clip: Clip): Wanted | null
  /** 用户选了系统的声音 */
  bySystem(): boolean
  /** 等到知道有没有密钥 */
  keyKnown(): Promise<boolean>
  /** 第一次要花钱以前问一次。答应过的马上是 ai；null 是关掉了，不念了 */
  agree(): Promise<'ai' | 'system' | null>
  /** 只听一句时念不了，换成了系统的声音，说一声为什么 */
  onFallback(code: string): void
}
/**
 * 一句用什么声音念。存着的优先；没有就请求；请求不了的：
 * 只听一句时用系统的声音，连续播放时停下，不自己换声音。只有这一句念不了的，这一句用系统的声音。
 */
export function createAloud({ sounds, wanted, bySystem, keyKnown, agree, onFallback }: AloudPorts) {
  /** 单句循环时，同一句不算好几次 */
  let last = ''
  /** 连着几句被拒绝。一直这样就不是哪一句的毛病，多半是模型不能用了 */
  let wrong = 0
  const give = (w: Wanted, piece: Aloud): Aloud => {
    if (w.key !== last) void background(() => sounds.played(w), { area: 'usage', code: 'storage.usage', level: 'warning', recovering: true })
    last = w.key
    return piece
  }
  const look = async (w: Wanted, alone: boolean): Promise<Aloud> => {
    try {
      const found = await sounds.find(w)
      if (found) return give(w, found)
      if (!(await keyKnown())) return 'system'
      const answer = await agree()
      if (answer !== 'ai') return answer ?? { error: null }
      const piece = await sounds.get(w)
      wrong = 0
      return give(w, piece)
    } catch (error) {
      const code = codeOf(error)
      // 付费结果的补存弹窗已经显示，不能再给一次提示。
      if (code === 'storage.paid') return alone ? 'system' : { error: null }
      if (isOwnFault(code)) {
        if (++wrong === REFUSED) onFallback(code)
        return 'system'
      }
      if (!alone) return { error: code }
      onFallback(code)
      return 'system'
    }
  }
  return (clip: Clip, alone: boolean): Aloud | Promise<Aloud> => {
    const w = wanted(clip)
    if (!w) return 'quiet'
    if (bySystem()) return 'system'
    const now = sounds.ready(w)
    if (now) return give(w, now)
    // 启动以后也会从其他设备收到声音。即使没有密钥，也要先查这一句。
    return look(w, alone)
  }
}
