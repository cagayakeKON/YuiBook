import type { DesktopBridge, DesktopEvents } from '@yuibook/shared/desktop'
import { DESKTOP_BRIDGE_VERSION } from '@yuibook/shared/desktop-names'

/** Windows 桌面版预加载放进来的桥。版本对不上时当作没有，页面照普通网页工作 */
export function desktop(): DesktopBridge | null {
  if (typeof window === 'undefined') return null
  const bridge = (window as unknown as { yuibookDesktop?: DesktopBridge }).yuibookDesktop
  return bridge?.version === DESKTOP_BRIDGE_VERSION ? bridge : null
}
export const isDesktop = (): boolean => desktop() !== null
export const onDesktop = <K extends keyof DesktopEvents>(name: K, fn: (value: DesktopEvents[K]) => void): (() => void) => desktop()?.on(name, fn) ?? (() => undefined)

let secure = true
/** 系统能不能加密保存密钥。不能时不保存，画面上说明原因 */
export const secretsReady = (): boolean => secure
/** 告诉主进程这一页在用谁的哪一套。启动时和换账号时都要说，没有说之前它不动任何东西 */
export async function enterDesktop(scope: { space: string; server: string; account: string; servers: string[] }): Promise<void> {
  const info = await desktop()?.enter(scope)
  if (info) secure = info.secure
}
