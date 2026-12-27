import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { setSettings, useNativeLang, useSettings } from '../../../data/index.ts'
import { ids } from '../../../testids.ts'
import { role, typeSize } from '../../../theme/index.ts'
import { Segmented } from '../../../ui/index.ts'
import { ThemeColorPicker } from '../ThemeColorPicker.tsx'
import { PhoneSheet } from './PhoneSheet.tsx'
import { DisplayModes, ReadingScene } from './ReadingScene.tsx'

export type HomeChoice = 'colors' | 'mode'

const Background = styled('div')({
  margin: '0 0 18px',
  '& > h3': { margin: '0 0 8px', fontSize: typeSize.caption, fontWeight: 600, color: role('on-surface') },
  '& .MuiToggleButtonGroup-root': { width: '100%' },
  '& .MuiToggleButton-root': { flex: 1, minHeight: 44, height: 'auto', lineHeight: 1.35, whiteSpace: 'normal', overflowWrap: 'anywhere', paddingInline: 5 },
})
export function HomeSheet({ choice, title, onClose }: { choice: HomeChoice; title: string; onClose(): void }) {
  const { t } = useTranslation('settings')
  const native = useNativeLang()
  const mode = useSettings((s) => s.phoneBackground)
  return (
    <PhoneSheet title={title} onClose={onClose} done>
      {choice === 'mode' ? (
        <DisplayModes native={native} />
      ) : (
        <>
          <ReadingScene native={native} />
          <Background>
            <h3>{t('phone.background.label')}</h3>
            <Segmented testId={ids.settings.phoneBackground} label={t('phone.background.label')} value={mode} onChange={(phoneBackground) => setSettings({ phoneBackground })} options={(['gradient', 'tint', 'flat'] as const).map((value) => ({ value, label: t(`phone.background.${value}`) }))} />
          </Background>
          <ThemeColorPicker />
        </>
      )}
    </PhoneSheet>
  )
}
