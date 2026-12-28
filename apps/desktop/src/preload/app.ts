import { DESKTOP_BRIDGE_VERSION, DESKTOP_CALLS, DESKTOP_EVENTS } from '@yuibook/shared/desktop-names'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { call, listen } from './wire.ts'

contextBridge.exposeInMainWorld('yuibookDesktop', {
  version: DESKTOP_BRIDGE_VERSION,
  ...Object.fromEntries(DESKTOP_CALLS.map((name) => [name, (input?: unknown) => call('app', name, input)])),
  on: (name: string, fn: (value: unknown) => void) => ((DESKTOP_EVENTS as readonly string[]).includes(name) ? listen(name, fn) : () => undefined),
  // 路径只在这里经过，网页拿到的还是它自己的 File
  drop: async (files: File[]) => {
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)
    return paths.length ? ((await ipcRenderer.invoke('yuibook:drop', paths)) as number) : 0
  },
})
