import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { diagnostics } from '../../diagnostics.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Button, Icon } from '../../ui/index.ts'
import { useLogDownload } from '../../ui/LogDownload.tsx'
import { Card, Lead, Line } from './parts.tsx'

/** 最上面先说好不好、有多少条。高度不变，下面的下载按钮就不会跑 */
const Status = styled('div')({
  display: 'grid',
  gridTemplateColumns: '44px minmax(0,1fr)',
  gap: '0 14px',
  alignItems: 'center',
  minHeight: 76,
  padding: '14px 18px 14px 16px',
  borderRadius: radius.field,
  background: role('paper'),
  '& > i': { display: 'grid', placeItems: 'center', width: 44, height: 44, borderRadius: corner.pill, background: role('secondary-container'), color: role('on-secondary-container') },
  '&[data-bad] > i': { background: `color-mix(in srgb, ${role('error')} 14%, transparent)`, color: role('error') },
  '& b': { display: 'block', fontSize: typeSize.subtitle, lineHeight: '26px', fontWeight: 500 },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
const Actions = styled('div')({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '12px 0 20px' })
/** 时间写在一起，只在两个时间中间换行 */
const Time = styled('span')({ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' })

/** 设置里的“诊断日志”：有没有错误、有多少条、下载。细节在下面 */
export function Diagnostics() {
  const { t, i18n } = useTranslation(['settings', 'common', 'account'])
  const here = useAccount((s) => s.here)
  const [scope, setScope] = useState(diagnostics.summary)
  const refresh = () => setScope(diagnostics.summary())
  const { status, save } = useLogDownload(refresh)
  const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const { count, errors, first, last, lastError, temporary } = scope
  return (
    <>
      <div data-testid={ids.settings.logSummary} data-count={count} aria-live="polite">
        <Status data-bad={errors ? '' : undefined}>
          <i>
            <Icon name={errors ? 'warning' : 'check'} size={22} />
          </i>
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
