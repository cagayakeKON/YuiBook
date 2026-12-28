import { QUICK_CALLS } from '@yuibook/shared/desktop-names'
import { contextBridge } from 'electron'
import { call, listen } from './wire.ts'

contextBridge.exposeInMainWorld('yuibookQuick', {
  ...Object.fromEntries(QUICK_CALLS.map((name) => [name, (input?: unknown) => call('quick', name, input)])),
  onChange: (fn: (value: unknown) => void) => listen('quick-state', fn),
})
