import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { needsSignIn, useCloud, useSync } from '../../data/sync/index.ts'
import { ids } from '../../testids.ts'
import type { IconName } from '../../ui/index.ts'
import { accountDialog } from '../account/index.ts'
import { openCloudSpace } from './store.ts'

export interface Attention {
  testId: string
  state: 'expired' | 'full'
  icon: IconName
  label: string
  open(): void
}
/** 手机书架上的红字：要重新登录，云端放不下了。点了直接去做。都好好的就是 null，不出现 */
export function useAttention(): Attention | null {
  const { t } = useTranslation('account')
  const { here, trouble } = useAccount()
  const full = useCloud((s) => s.full)
  if (!here) return null
  if (needsSignIn(trouble)) return { testId: ids.account.expired, state: 'expired', icon: 'user', label: t('expired'), open: () => accountDialog.open({ at: 'signIn', email: here.email }) }
  return full ? { testId: ids.account.full, state: 'full', icon: 'upload', label: t('full'), open: openCloudSpace } : null
}

/**
 * 底栏、侧栏的红点和设置里的账号摘要共用原因。正常离线、等待上传和正在重试时不打扰。
 * 手机上的快捷弹窗没有红点带路，all 写 false，只说要重新登录。
 */
export function useSettingsAlert(all = true): string | undefined {
  const { t } = useTranslation('account')
  const attention = useAttention()
  const signedIn = useAccount((s) => !!s.here)
  const failed = useSync((s) => !s.working && !!s.trouble && s.trouble !== 'offline')
  if (attention?.state === 'expired') return attention.label
  if (!all) return undefined
  return attention?.label ?? (signedIn && failed ? t('sync.failedShort') : undefined)
}
