import { create } from 'zustand'
import { nameHere } from './space.ts'

/**
 * 离开书以后，要不要接着念。平时关着。
 * 只记在这台设备上，不同步：家里的 iPad 想边找书边听，带出门的手机不一定。每个账号各记各的。
 * 只记开没开，不记正在念什么，所以下次打开应用不会自己出声。
 */
const KEY = nameHere('yuibook.backgroundPlayback')
const read = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}
export const useBackgroundPlayback = create<{ on: boolean }>(() => ({ on: read() }))
export function setBackgroundPlayback(on: boolean): void {
  useBackgroundPlayback.setState({ on })
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // 存不下就只管这一次，下次打开又是关着
  }
}
