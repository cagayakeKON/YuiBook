import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { setSettings, useSettings } from '../../data/index.ts'
import { enableQuotes, useQuotes } from '../../engine/quotes.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Switch } from '../../ui/index.ts'
import { onPhone } from './parts.tsx'

const Row = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: 16,
  '& > div': { flex: 1 },
  '& small': { display: 'block', lineHeight: 1.5, marginTop: 4, fontSize: typeSize.caption, color: role('on-surface-variant') },
  // 桌面和平板的设置页里，和上面几行同一条线、同样的字
  '&[data-desktop]': { minHeight: 82, padding: '12px 0', borderBottom: `1px solid ${role('outline-variant')}`, fontSize: typeSize.bodySmall, fontWeight: 550, '& small': { fontSize: typeSize.captionSmall, lineHeight: '20px', fontWeight: 400 } },
  [onPhone]: {
    padding: '10px 0 0',
    fontSize: typeSize.body,
    fontWeight: 500,
    '& small': { fontSize: typeSize.caption, fontWeight: 400, color: role('on-surface-variant') },
  },
})

export function AiSwitches({ desktop = false }: { desktop?: boolean }) {
  const { t } = useTranslation('settings')
  const on = useQuotes((s) => s.on)
  const autoWordStudy = useSettings((s) => s.autoWordStudy)
  return (
    <>
      <Row data-desktop={desktop ? '' : undefined}>
        <div>
          {t('autoWordStudy')}
          <small>{t('autoWordStudyHint')}</small>
        </div>
        <Switch testId={ids.settings.autoWordStudy} checked={autoWordStudy} label={t('autoWordStudy')} onChange={(value) => setSettings({ autoWordStudy: value })} />
      </Row>
      <Row data-desktop={desktop ? '' : undefined}>
        <div>
          {t('quotes')}
          <small>{t('quoteHint')}</small>
        </div>
        <Switch testId={ids.settings.quotes} checked={on} label={t('quotes')} onChange={enableQuotes} />
      </Row>
    </>
  )
}
