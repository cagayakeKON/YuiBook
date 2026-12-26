/** 测速时才有人听（scripts/perf.mjs 装上）。只说走了哪条路、量了第几份、等了多久这样的代号和数，不说书名和正文 */
type Listener = (name: 'path' | 'estimate' | 'measured' | 'reused' | 'idle' | 'cost', value: string | number) => void
export const trace: Listener = (name, value) => (globalThis as { __yuibookTrace?: Listener }).__yuibookTrace?.(name, value)
