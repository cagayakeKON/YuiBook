import { create } from 'zustand'

/**
 * 弹窗的开关。关掉以后内容还留着，所以误关了可以“接着改”；
 * 重新打开别的东西时换一个 session，里面的草稿就清空。
 */
export function createDialogStore<T>() {
  const use = create<{ open: boolean; value: T | null; session: number }>(() => ({ open: false, value: null, session: 0 }))
  return {
    use,
    open: (value: T) => use.setState((s) => ({ open: true, value, session: s.session + 1 })),
    reopen: () => use.setState({ open: true }),
    close: () => use.setState({ open: false }),
  }
}
