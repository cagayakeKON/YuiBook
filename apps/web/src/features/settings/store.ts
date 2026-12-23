import { create } from 'zustand'
import type { ModelUse } from '../../data/index.ts'

export type Section = 'look' | 'models' | 'keys' | 'usage'
/** 名字是专有的，不用翻译 */
export const NAMES = { openrouter: 'OpenRouter', deepgram: 'Deepgram' } as const
interface State {
  open: boolean
  /** null 是还没选哪一类 */
  section: Section | null
  /** 正在给哪件事选模型 */
  picking: ModelUse | null
  /** 在用量里，正在整理存下来的朗读 */
  tidying: boolean
}
export const useSettingsView = create<State>(() => ({ open: false, section: null, picking: null, tidying: false }))
/** 可以直接打开某一类，比如任务因为没有密钥停下时 */
export const openSettings = (section: Section | null = null): void => useSettingsView.setState({ open: true, section, picking: null, tidying: false })
export const closeSettings = (): void => useSettingsView.setState({ open: false })
export const showSection = (section: Section | null): void => useSettingsView.setState({ section, picking: null, tidying: false })
export const pickModel = (picking: ModelUse | null): void => useSettingsView.setState({ picking })
export const tidySpeech = (tidying: boolean): void => useSettingsView.setState({ tidying })
