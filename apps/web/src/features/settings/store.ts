import { create } from 'zustand'
import type { ModelUse } from '../../data/index.ts'

export type Section = 'account' | 'look' | 'models' | 'keys' | 'usage' | 'diagnostics' | 'updates'
/** 名字是专有的，不用翻译 */
export const NAMES = { openrouter: 'OpenRouter', deepgram: 'Deepgram' } as const
interface State {
  open: false | 'dialog' | 'rail' | 'page'
  /** 快捷进入密钥时保留来源。只有主动换栏目才关闭来源弹窗。 */
  keyShortcut: { onNavigate?: () => void } | null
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
export const shortcutView = { ...initial, section: 'keys' } as const
export const useSettingsView = create<State>(() => ({ ...initial, open: false, keyShortcut: null }))
export const useKeyShortcut = () => useSettingsView((s) => s.keyShortcut)
export const closeKeyShortcut = (): void => useSettingsView.setState({ keyShortcut: null })
export const phoneSettings = () => matchMedia('(max-width: 599.95px)').matches
/** 从书架首次提示直接进安装说明。宽屏用快捷弹窗，窄屏转到设置页。 */
export const openInstallGuide = (): void => useSettingsView.setState({ ...initial, open: 'rail', section: 'look', pwaOpen: 'guide' })
/** 换了同步服务器以后，页面从 /settings#account 重新打开，直接到账号，好接着登录 */
export const openSettingsPage = (resume: boolean): void => useSettingsView.setState(resume ? { open: 'page' } : { ...initial, open: 'page', section: location.hash === '#account' ? 'account' : null })
/** 页面内的快捷操作沿用当前容器，不再叠加一个设置弹窗。 */
export function openSettings(section: Section | null = null, onNavigate?: () => void): void {
  // 与手机底栏同一断点。保留阅读、查询和任务的现场，不向原来的设置栈里插入首页。
  if (section === 'keys' && phoneSettings()) {
    useSettingsView.setState({ keyShortcut: onNavigate ? { onNavigate } : {} })
    return
  }
  useSettingsView.setState((s) => ({ ...initial, open: s.open || 'dialog', section }))
}
/** 云端放不下时，直接到能删东西的地方 */
export const openCloudSpace = (): void => useSettingsView.setState((s) => ({ ...initial, open: s.open || 'dialog', section: 'account', managing: 'cloud' }))
export const closeSettings = (): void => useSettingsView.setState({ open: false })
export const settingsVisible = (): boolean => {
  const { open, keyShortcut } = useSettingsView.getState()
  return !!open || !!keyShortcut
}
export const showSection = (section: Section | null): void => useSettingsView.setState({ ...initial, section })
export const pickModel = (picking: ModelUse | null): void => useSettingsView.setState({ picking })
/** 和手机从首页点已存内容使用同一份状态，调整窗口时保留分类。 */
export const showStored = (): void => useSettingsView.setState({ ...initial, tidying: true })
export const tidyStored = (tidying: boolean): void => useSettingsView.setState({ tidying })
export const openPwaSettings = (pwaOpen: boolean): void => useSettingsView.setState({ pwaOpen })
export const manage = (managing: State['managing']): void => useSettingsView.setState({ managing })
