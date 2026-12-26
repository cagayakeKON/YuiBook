import { create } from 'zustand'
import type { ModelUse } from '../../data/index.ts'

export type Section = 'account' | 'look' | 'models' | 'keys' | 'usage' | 'diagnostics'
/** 名字是专有的，不用翻译 */
export const NAMES = { openrouter: 'OpenRouter', deepgram: 'Deepgram' } as const
interface State {
  open: false | 'dialog' | 'rail' | 'page'
  /** null 是还没选哪一类 */
  section: Section | null
  /** 正在给哪件事选模型 */
  picking: ModelUse | null
  /** 在用量里，正在整理存下来的内容 */
  tidying: boolean
  /** 正在看安装与离线子页，返回时恢复原设置页 */
  pwaOpen: boolean | 'guide'
  /** 在账号里，正在看连接的应用、云端空间；或者管理员正在看邀请和账号 */
  managing: 'apps' | 'cloud' | 'people' | null
}
const initial = { section: null, picking: null, tidying: false, pwaOpen: false, managing: null }
export const useSettingsView = create<State>(() => ({ ...initial, open: false }))
/** 只有主导航的设置会随窗口缩窄转入独立页。保留已选分类和详情。 */
export const openRailSettings = (): void => useSettingsView.setState({ ...initial, open: 'rail' })
/** 从书架首次提示直接进安装说明。与侧栏共用窄屏转入设置页的逻辑。 */
export const openInstallGuide = (): void => useSettingsView.setState({ ...initial, open: 'rail', section: 'look', pwaOpen: 'guide' })
/** 换了同步服务器以后，页面从 /settings#account 重新打开，直接到账号，好接着登录 */
export const openSettingsPage = (resume: boolean): void => useSettingsView.setState(resume ? { open: 'page' } : { ...initial, open: 'page', section: location.hash === '#account' ? 'account' : null })
/** 页面内的快捷操作沿用当前容器，不再叠加一个设置弹窗。 */
export const openSettings = (section: Section | null = null): void => useSettingsView.setState((s) => ({ ...initial, open: s.open || 'dialog', section }))
/** 云端放不下时，直接到能删东西的地方 */
export const openCloudSpace = (): void => useSettingsView.setState((s) => ({ ...initial, open: s.open || 'dialog', section: 'account', managing: 'cloud' }))
export const closeSettings = (): void => useSettingsView.setState({ open: false })
export const settingsVisible = (): boolean => !!useSettingsView.getState().open
export const showSection = (section: Section | null): void => useSettingsView.setState({ ...initial, section })
export const pickModel = (picking: ModelUse | null): void => useSettingsView.setState({ picking })
export const tidyStored = (tidying: boolean): void => useSettingsView.setState({ tidying })
export const openPwaSettings = (pwaOpen: boolean): void => useSettingsView.setState({ pwaOpen })
export const manage = (managing: State['managing']): void => useSettingsView.setState({ managing })
