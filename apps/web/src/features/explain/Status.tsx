import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { canRetry, inSettings, type Trouble } from '../../i18n/trouble.ts'
import { ids } from '../../testids.ts'
import { role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { Button, Spin } from '../../ui/index.ts'
import { openSettings } from '../settings/index.ts'

const Root = styled('span')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0 10px',
  fontSize: '1rem',
  lineHeight: '24px',
  fontWeight: 400,
  color: role('on-surface-variant'),
  '& > svg': { color: role('primary'), flex: 'none' },
  '& > .extra': { marginLeft: 'auto' },
})
/** “AI 正在查这一句…”。等得久了换一句话。extra 放在右边 */
export function Asking({ slow, what = 'asking', extra }: { slow: boolean; what?: 'asking' | 'askingWord' | 'askingAnswer' | 'thinking'; extra?: ReactNode }) {
  const { t } = useTranslation('explain')
  return (
    <Root data-testid={ids.explain.asking} data-slow={slow || undefined}>
      <Spin size={18} />
      <span>{t(slow ? 'slow' : what)}</span>
      {extra && <span className="extra">{extra}</span>}
    </Root>
  )
}
const Hidden = styled('span')(visuallyHidden)
/** 念给读屏软件听：正在查、查好了 */
export function Spoken({ asking, slow, done }: { asking: boolean; slow: boolean; done: boolean }) {
  const { t } = useTranslation('explain')
  return <Hidden role="status">{asking ? t(slow ? 'slow' : 'asking') : done ? t('ready') : ''}</Hidden>
}

const Buttons = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: 8, margin: 'var(--help-margin, 8px 0 14px)', '& > button': { height: 44, fontSize: typeSize.bodySmall } })
/** 没有做成时能按的。解决的办法放在最前面 */
export function TroubleButtons({ trouble, onRetry, children }: { trouble: Trouble; onRetry(): void; children?: ReactNode }) {
  const { t } = useTranslation('explain')
  const section = inSettings(trouble)
  return (
    <Buttons>
      {section && (
        <Button testId={ids.explain.settings} variant="tonal" onClick={() => openSettings(section)}>
          {t('goSettings')}
        </Button>
      )}
      {canRetry(trouble) && (
        <Button testId={ids.explain.retry} variant="tonal" icon="retry" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
      {children}
    </Buttons>
  )
}
