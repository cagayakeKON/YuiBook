import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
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
  '& small': { display: 'block', lineHeight: 1.5, marginTop: 4 },
  [onPhone]: {
    padding: '10px 0 0',
    fontSize: typeSize.body,
    fontWeight: 500,
    '& small': { fontSize: typeSize.caption, fontWeight: 400, color: role('on-surface-variant') },
  },
})

export function QuoteSwitch() {
  const { t } = useTranslation('settings')
  const on = useQuotes((s) => s.on)
  return (
    <Row>
      <div>
        {t('quotes')}
        <small>{t('quoteHint')}</small>
      </div>
      <Switch testId={ids.settings.quotes} checked={on} label={t('quotes')} onChange={enableQuotes} />
    </Row>
  )
}
