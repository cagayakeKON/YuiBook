import { background } from '../../errors.ts'
import { codeOf } from '../send.ts'
import type { Wanted } from './key.ts'
import { isOwnFault, type Sounds } from './sounds.ts'

/** 前面总要有这么多秒做好的 */
const SECONDS = 20
const AT_ONCE = 3

/** 第几句：要念什么。null 是没有字；wait 是那一章还没有读进来；end 是到头了，或者从这里起是录音 */
export type Next = { wanted: Wanted | null; seconds: number } | { wait: Promise<unknown> } | 'end'
export interface AheadPorts {
  sounds: Pick<Sounds, 'ready' | 'find' | 'get' | 'isHopeless' | 'isFull'>
  next(bookId: string, index: number): Next
  /** 现在还能不能花钱 */
  allowed(): boolean
  /** 还在连续播放这本书吗。停下就不再发新的 */
  going(bookId: string): boolean
  rate(): number
}
/** 连续播放时往后做几句，听到那里就不用等 */
export function createAhead({ sounds, next, allowed, going, rate }: AheadPorts): (bookId: string, index: number) => void {
  let at = { bookId: '', index: -1 }
  let busy = 0
  const doing = new Set<string>()
  const missing = new Set<string>()
  const pump = () => {
    const { bookId, index } = at
    let seconds = 0
    for (let i = index + 1; seconds < SECONDS * rate() && busy < AT_ONCE; i++) {
      if (!going(bookId)) return
      const it = next(bookId, i)
      if (it === 'end') return
      if ('wait' in it) {
        void background(
          async () => {
            await it.wait
            if (at.bookId === bookId && at.index === index) pump()
          },
          { area: 'speech', level: 'warning', code: 'storage.read', recovering: true },
        )
        return
      }
      seconds += it.seconds
      const w = it.wanted
      if (!w || doing.has(w.key) || sounds.ready(w) || sounds.isHopeless(w)) continue
      const canBuy = allowed() && !sounds.isFull()
      if (!canBuy && missing.has(w.key)) continue
      busy++
      doing.add(w.key)
      // 不能花钱的时候，存着的也先拿到手上
      const work = canBuy ? sounds.get(w) : sounds.find(w)
      work.then(
        (piece) => {
          if (!piece && at.bookId === bookId && at.index === index) missing.add(w.key)
          over(w.key, true)
        },
        // 没有网、没有额度：等听到那一句再试一次、再说，这里不接着发
        (error) => over(w.key, isOwnFault(codeOf(error))),
      )
    }
  }
  const over = (key: string, on: boolean) => {
    busy--
    doing.delete(key)
    if (on) pump()
  }
  return (bookId, index) => {
    if (at.bookId !== bookId || at.index !== index) missing.clear()
    at = { bookId, index }
    pump()
  }
}
