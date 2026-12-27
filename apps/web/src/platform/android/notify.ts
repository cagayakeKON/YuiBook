import { isAndroidNative } from './bridge.ts'

export interface YuiBookNotifyPlugin {
  setLanguage?(options: { language: string }): Promise<void>
  checkPermission(): Promise<{ granted: boolean }>
  requestPermission(): Promise<{ granted: boolean }>
  showResult(options: { tag: string; title: string; body: string }): Promise<{ ok: boolean }>
  cancel(options: { tag: string }): Promise<{ ok: boolean }>
}

function notifyPlugin(): YuiBookNotifyPlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookNotify?: YuiBookNotifyPlugin } } }).Capacitor?.Plugins?.YuiBookNotify ?? null
}

/** 也供进程重启后的 Worker 使用。旧版本没有这个方法。 */
export async function setNotificationLanguage(language: string): Promise<void> {
  await notifyPlugin()?.setLanguage?.({ language })
}

let askedOnce = false

/** 仅在首次触发后台任务时请求通知权限，拒绝不影响任务继续执行 */
export async function requestBackgroundNotificationPermission(): Promise<boolean> {
  const plugin = notifyPlugin()
  if (!plugin) return false
  if (askedOnce) {
    try {
      return Boolean((await plugin.checkPermission())?.granted)
    } catch {
      return false
    }
  }
  askedOnce = true
  try {
    return Boolean((await plugin.requestPermission())?.granted)
  } catch {
    return false
  }
}

export async function showNativeNotification(tag: string, title: string, body: string): Promise<void> {
  const plugin = notifyPlugin()
  if (!plugin) return
  try {
    await plugin.showResult({ tag, title, body })
  } catch {
    // 通知失败不影响主流程
  }
}

export function resetNotifyStateForTest(): void {
  askedOnce = false
}
