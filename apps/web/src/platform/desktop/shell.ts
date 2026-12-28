import type { DesktopPlaying, DesktopWork } from '@yuibook/shared/desktop'
import { background } from '../../errors.ts'
import { desktop } from './bridge.ts'

const quietly = (send: () => Promise<unknown> | undefined) => void background(async () => void (await send()), { area: 'app', code: 'app.capability', level: 'warning', recovering: true })
/** 内容没有变就不发。播放位置一秒说一次就够，窗口外面看的都是这一份 */
function whenChanged<T>(send: (value: T) => void) {
  let last = ''
  return (value: T) => {
    const text = JSON.stringify(value)
    if (text === last) return
    last = text
    send(value)
  }
}
export const reportPlaying = whenChanged((now: DesktopPlaying | null) => quietly(() => desktop()?.playing(now)))
export const reportWork = whenChanged((now: DesktopWork) => quietly(() => desktop()?.work(now)))
export const reportTheme = whenChanged((now: { mode: 'system' | 'light' | 'dark'; background: string }) => quietly(() => desktop()?.theme(now)))
