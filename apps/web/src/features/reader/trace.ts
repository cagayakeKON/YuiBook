/** 测速时才有人听（scripts/perf.mjs 装上）。只说走了哪条路、量了第几份这样的代号，不说书名和正文 */
type Listener = (name: 'path' | 'estimate' | 'measured', value: string | number) => void
export const trace: Listener = (name, value) => (globalThis as { __yuibookTrace?: Listener }).__yuibookTrace?.(name, value)
