import '../strict.ts'
import '@fontsource-variable/google-sans-flex'
import '@fontsource-variable/noto-sans-jp'
import '@fontsource-variable/noto-sans-sc'
import { type ReactNode, StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Providers } from '../app/Providers.tsx'

interface Shared {
  dark: boolean
  language: string
  text: Record<string, string>
}
interface Bridge<S extends Shared> {
  read(): Promise<S>
  resize(size: { height: number }): Promise<void>
  onChange(fn: (state: S) => void): () => void
}
/** 桥只在桌面版的这两扇窗里有。没有就什么也不画 */
export const bridgeOf = <B,>(name: string): B | undefined => (window as unknown as Record<string, B | undefined>)[name]

/** 填上 {{name}} 这样的空位 */
export const fill = (text: string | undefined, values: Record<string, string | number> = {}): string => (text ?? '').replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ''))

/**
 * 小窗的外壳。文字、明暗和内容都是主进程给的，这里不打开数据库、不排队、不播放。
 * 高度跟着内容走，量好了告诉主进程。
 */
function Panel<S extends Shared>({ bridge, close, draw }: { bridge: Bridge<S>; close(): void; draw(state: S): ReactNode }) {
  const [state, set] = useState<S | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let changed = false
    const off = bridge.onChange((next) => {
      changed = true
      set(next)
    })
    void bridge.read().then((first) => changed || set(first))
    return off
  }, [bridge])
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !e.isComposing && close()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [close])
  const ready = state !== null
  useLayoutEffect(() => {
    if (!ready || !root.current) return
    const el = root.current
    const observer = new ResizeObserver(() => void bridge.resize({ height: Math.min(600, Math.max(80, Math.ceil(el.getBoundingClientRect().height))) }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [bridge, ready])
  useLayoutEffect(() => {
    if (!state) return
    document.documentElement.dataset.theme = state.dark ? 'dark' : 'light'
    document.documentElement.lang = state.language
  }, [state])
  return state && <div ref={root}>{draw(state)}</div>
}
export function openPanel<S extends Shared>(bridge: Bridge<S>, close: () => void, draw: (state: S) => ReactNode): void {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <Providers>
        <Panel bridge={bridge} close={close} draw={draw} />
      </Providers>
    </StrictMode>,
  )
}
