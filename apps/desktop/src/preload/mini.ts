import { MINI_CALLS } from '@yuibook/shared/desktop-names'
import { contextBridge } from 'electron'
import { call, listen } from './wire.ts'

contextBridge.exposeInMainWorld('yuibookMini', {
  ...Object.fromEntries(MINI_CALLS.map((name) => [name, (input?: unknown) => call('mini', name, input)])),
  onChange: (fn: (value: unknown) => void) => listen('mini-state', fn),
})
