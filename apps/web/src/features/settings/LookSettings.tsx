import { uiLanguages } from '@yuibook/locales'
import { useTranslation } from 'react-i18next'
import { type Settings, setSettings, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { Pick, Segmented } from '../../ui/index.ts'
import { Card, Line } from './parts.tsx'

const SYSTEM = 'system'
/** 界面的语言和外观 */
export function LookSettings() {
  const { t } = useTranslation('settings')
  const { uiLanguage, theme } = useSettings()
  return (
    <Card>
      <Line title={t('language')} hint={t('languageHint')}>
        <Pick testId={ids.settings.language} label={t('language')} value={uiLanguage ?? SYSTEM} onChange={(v) => setSettings({ uiLanguage: v === SYSTEM ? null : v })} groups={[{ options: [{ value: SYSTEM, label: t('followSystem') }, ...uiLanguages.map((l) => ({ value: l.code, label: l.name }))] }]} />
      </Line>
      <Line title={t('theme')}>
        <Segmented<Settings['theme']>
          testId={ids.settings.theme}
          label={t('theme')}
          value={theme}
          onChange={(v) => setSettings({ theme: v })}
          options={[
            { value: 'system', label: t('system') },
            { value: 'light', label: t('light') },
            { value: 'dark', label: t('dark') },
          ]}
        />
      </Line>
    </Card>
  )
}
