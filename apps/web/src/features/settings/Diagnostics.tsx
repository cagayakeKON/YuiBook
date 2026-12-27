import { styled } from '@mui/material/styles'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { diagnostics } from '../../diagnostics.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, Icon } from '../../ui/index.ts'
import { useLogDownload } from '../../ui/LogDownload.tsx'
import { Card, Lead, Line, onPhone, PhoneGroup, StatusMark } from './parts.tsx'

/** 设置入口只提醒尚未查看的错误，查看历史不改变日志本身。 */
export function useLogStatus(empty: string, open = true) {
  const { t } = useTranslation('settings')
  const unread = useSyncExternalStore(diagnostics.subscribe, () => (open ? diagnostics.unreadErrors() : null))
  if (unread) return { text: t('logs.newErrors', { count: unread }), bad: true }
  return { text: unread === null ? empty : t('logs.noNew'), bad: false }
}

/** 历史摘要的高度不变，下面的下载按钮就不会跑 */
const Status = styled('div')({
  display: 'grid',
  gridTemplateColumns: '44px minmax(0,1fr)',
  gap: '0 14px',
  alignItems: 'center',
  minHeight: 76,
  padding: '14px 18px 14px 16px',
  borderRadius: radius.field,
  background: role('paper'),
  [onPhone]: { padding: '6px 0 12px', gridTemplateColumns: '46px minmax(0,1fr)', background: 'transparent', '& b': { fontSize: typeSize.titleSmall, lineHeight: '28px', fontWeight: 600 }, '& small': { marginTop: 3 } },
  '& > i[data-dialog]': { width: 44, height: 44, background: role('secondary-container'), color: role('on-secondary-container') },
  '& b': { display: 'block', fontSize: typeSize.subtitle, lineHeight: '26px', fontWeight: 500 },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
const Actions = styled('div')({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '12px 0 20px' })
/** 时间写在一起，只在两个时间中间换行 */
const Time = styled('span')({ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })

/** 设置里的“诊断日志”：有没有错误、有多少条、下载。细节在下面 */
export function Diagnostics({ phone = false }: { phone?: boolean }) {
  const { t, i18n } = useTranslation(['settings', 'common', 'account'])
  const here = useAccount((s) => s.here)
  const [scope, setScope] = useState(diagnostics.summary)
  useEffect(() => scope.markSeen(), [scope])
  const refresh = () => setScope(diagnostics.summary())
  const { status, save } = useLogDownload(refresh)
  const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const { count, errors, first, last, lastError, temporary } = scope
  return (
    <>
      <div data-testid={ids.settings.logSummary} data-count={count} aria-live="polite">
        <Status>
          <StatusMark data-dialog={phone ? undefined : ''} data-bad={phone && errors ? '' : undefined}>
            <Icon name={errors ? (phone ? 'warning' : 'clock') : 'check'} size={phone ? 24 : 22} />
          </StatusMark>
          <div>
            <b>{errors ? t('logs.errors', { count: errors }) : t('logs.none')}</b>
            <small>{t('logs.scope', { count })}</small>
          </div>
        </Status>
      </div>
      <Actions>
        <Button testId={ids.app.logDownload} variant="filled" icon="save" onClick={save}>
          {status === 'failed' ? t('logs.retry') : t('common:diagnostics.download')}
        </Button>
        <Button testId={ids.settings.logRefresh} icon="retry" onClick={refresh}>
          {t('logs.refresh')}
        </Button>
      </Actions>
      {status === 'started' && <Lead role="status">{t('logs.started')}</Lead>}
      {status === 'failed' && (
        <Lead role="alert" data-testid={ids.app.logFailure} sx={{ color: role('error') }}>
          {t('common:diagnostics.failed')}
        </Lead>
      )}
      {phone && <PhoneGroup>{t('phone.groups.records')}</PhoneGroup>}
      <Card>
        {lastError && (
          <Line title={t('logs.recent')} hint={lastError.code}>
            <Time>{format.format(lastError.time)}</Time>
          </Line>
        )}
        {first !== undefined && last !== undefined && (
          <Line
            title={t('logs.span')}
            hint={
              <>
                <Time>{format.format(first)}</Time>
                {format.format(first) !== format.format(last) && (
                  <>
                    {' – '}
                    <Time>{format.format(last)}</Time>
                  </>
                )}
              </>
            }
          />
        )}
        <Line title={t('logs.profile')} hint={here ? here.email : t('logs.guest')} />
        {temporary && <Line title={t('logs.unsaved')} hint={t('logs.temporary')} />}
      </Card>
      <Lead sx={{ mt: 2.5 }}>{t('common:diagnostics.detail')}</Lead>
    </>
  )
}
