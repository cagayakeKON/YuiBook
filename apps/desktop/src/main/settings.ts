import { z } from 'zod'
import { readJson, writeWhole } from './disk.ts'

const box = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
export type Box = z.infer<typeof box>
/** 只和这台电脑有关的，不同步 */
const shape = z.object({
  window: z.object({ box, maximized: z.boolean(), fullscreen: z.boolean() }).nullable().catch(null),
  mini: z.object({ x: z.number(), y: z.number() }).nullable().catch(null),
  lookup: z.object({ on: z.boolean(), keys: z.string() }).catch({ on: false, keys: 'Ctrl+Alt+K' }),
  notifications: z.boolean().catch(true),
  cache: z.string().nullable().catch(null),
  language: z.string().catch(''),
  /** 上一次关闭窗口时说过它还在托盘里 */
  hidden: z.boolean().catch(false),
})
export type Settings = z.infer<typeof shape>

/** 读坏了就用默认值，不影响打开 */
export function openSettings(path: string) {
  let now = shape.parse(readJson(path) ?? {})
  return {
    get: () => now,
    set(next: Partial<Settings>) {
      now = { ...now, ...next }
      writeWhole(path, JSON.stringify(now))
    },
  }
}
export type SettingsStore = ReturnType<typeof openSettings>

const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
/** 上次的位置还在现在接着的屏幕上才照用。屏幕拔掉、换了缩放以后，挪回看得见的地方 */
export function fitBox(saved: Box | null, screens: readonly Box[], least: { width: number; height: number }, first: { width: number; height: number }): Box {
  const main = screens[0] ?? { x: 0, y: 0, width: 1280, height: 720 }
  const at = saved ? screens.reduce((best, one) => (area(saved, one) > area(saved, best) ? one : best), main) : main
  const width = Math.round(Math.min(at.width, Math.max(least.width, saved?.width ?? first.width)))
  const height = Math.round(Math.min(at.height, Math.max(least.height, saved?.height ?? first.height)))
  // 露在外面的不到一小块，就算看不见了
  if (!saved || area(saved, at) < 160 * 80) return { x: Math.round(at.x + (at.width - width) / 2), y: Math.round(at.y + (at.height - height) / 2), width, height }
  return { x: Math.round(Math.min(Math.max(saved.x, at.x), at.x + at.width - width)), y: Math.round(Math.min(Math.max(saved.y, at.y), at.y + at.height - height)), width, height }
}
