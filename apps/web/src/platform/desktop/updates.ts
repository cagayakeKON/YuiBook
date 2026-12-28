import { desktop } from './bridge.ts'

/** 桌面版的更新由主进程检查、下载和核对，用法和安卓的更新插件一样。没有按流量计费这一步 */
export function desktopUpdater() {
  const bridge = desktop()
  return (
    bridge && {
      status: () => bridge.updateStatus(),
      check: (options: { manual: boolean }) => bridge.updateCheck(options),
      allowData: () => bridge.updateStatus(),
      prepare: (options: { target: string }) => bridge.updatePrepare(options),
      install: (options: { target: string }) => bridge.updateInstall(options),
      release: () => bridge.updateRelease(),
    }
  )
}
