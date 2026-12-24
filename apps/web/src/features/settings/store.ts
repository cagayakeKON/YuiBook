import { create } from 'zustand'
import type { ModelUse } from '../../data/index.ts'

export type Section = 'account' | 'look' | 'models' | 'keys' | 'usage' | 'diagnostics'
/** 名字是专有的，不用翻译 */
export const NAMES = { openrouter: 'OpenRouter', deepgram: 'Deepgram' } as const
interface State {
  open: boolean
  /** null 是还没选哪一类 */
  section: Section | null
  /** 正在给哪件事选模型 */
  picking: ModelUse | null
  /** 在用量里，正在整理存下来的内容 */
  tidying: boolean
  /** 在账号里，正在看连接的应用、云端空间；或者管理员正在看邀请和账号 */
  managing: 'apps' | 'cloud' | 'people' | null
}
export const useSettingsView = create<State>(() => ({ open: false, section: null, picking: null, tidying: false, managing: null }))
/** 可以直接打开某一类，比如任务因为没有密钥停下时 */
export const openSettings = (section: Section | null = null): void => useSettingsView.setState({ open: true, section, picking: null, tidying: false, managing: null })
/** 云端放不下时，直接到能删东西的地方 */
export const openCloudSpace = (): void => useSettingsView.setState({ open: true, section: 'account', picking: null, tidying: false, managing: 'cloud' })
export const closeSettings = (): void => useSettingsView.setState({ open: false })
export const settingsVisible = (): boolean => useSettingsView.getState().open
export const showSection = (section: Section | null): void => useSettingsView.setState({ section, picking: null, tidying: false, managing: null })
export const pickModel = (picking: ModelUse | null): void => useSettingsView.setState({ picking })
export const tidyStored = (tidying: boolean): void => useSettingsView.setState({ tidying })
export const manage = (managing: State['managing']): void => useSettingsView.setState({ managing })
