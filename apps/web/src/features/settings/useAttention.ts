import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { needsSignIn, useCloud } from '../../data/sync/index.ts'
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
/** 导航栏和手机书架上的红字：要重新登录，云端放不下了。点了直接去做。都好好的就是 null，不出现 */
export function useAttention(): Attention | null {
  const { t } = useTranslation('account')
  const { here, trouble } = useAccount()
  const full = useCloud((s) => s.full)
  if (!here) return null
  if (needsSignIn(trouble)) return { testId: ids.account.expired, state: 'expired', icon: 'user', label: t('expired'), open: () => accountDialog.open({ at: 'signIn', email: here.email }) }
  return full ? { testId: ids.account.full, state: 'full', icon: 'upload', label: t('full'), open: openCloudSpace } : null
}
