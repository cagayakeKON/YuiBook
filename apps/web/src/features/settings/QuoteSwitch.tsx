import { useTranslation } from 'react-i18next'
import { enableQuotes, useQuotes } from '../../engine/quotes.ts'
import { ids } from '../../testids.ts'
import { Switch } from '../../ui/index.ts'
export function QuoteSwitch() {
  const { t } = useTranslation('settings')
  const on = useQuotes((s) => s.on)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16 }}>
      <div style={{ flex: 1 }}>
        {t('quotes')}
        <small style={{ display: 'block', lineHeight: 1.5, marginTop: 4 }}>{t('quoteHint')}</small>
      </div>
      <Switch testId={ids.settings.quotes} checked={on} label={t('quotes')} onChange={enableQuotes} />
    </div>
  )
}
