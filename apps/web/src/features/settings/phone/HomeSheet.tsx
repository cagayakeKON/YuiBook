import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { useTranslation } from 'react-i18next'
import { setSettings, useNativeLang, useSettings } from '../../../data/index.ts'
import { ids, partOf } from '../../../testids.ts'
import { corner, role, typeSize } from '../../../theme/index.ts'
import { Pressable } from '../../../ui/index.ts'
import { ThemeColorPicker } from '../ThemeColorPicker.tsx'
import { PhoneIcon } from './icons.tsx'
import { PhoneSheet } from './PhoneSheet.tsx'
import { DisplayModes, ReadingScene } from './ReadingScene.tsx'
import { PhoneNote } from './styles.ts'

export type HomeChoice = 'ui' | 'explain' | 'colors' | 'mode'

const Option = styled(Pressable)({
  '&&': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 52,
    width: '100%',
    padding: '8px 6px',
    borderRadius: corner.row,
    fontSize: typeSize.body,
    lineHeight: '22px',
    overflowWrap: 'anywhere',
  },
  '&[aria-pressed=true]': { color: role('primary'), fontWeight: 600 },
  '&.Mui-focusVisible': { outline: `2px solid ${role('primary')}`, outlineOffset: -2 },
})

export function HomeSheet({ choice, title, onClose }: { choice: HomeChoice; title: string; onClose(): void }) {
  const { t } = useTranslation('settings')
  const native = useNativeLang()
  const ui = useSettings((s) => s.uiLanguage)
  const explain = choice === 'explain'
  const choices = explain
    ? nativeLanguages.map(({ code, label }) => ({ id: code, label, pick: () => setSettings({ nativeLang: code }) }))
    : [{ id: 'system', label: t('phone.systemLanguage'), pick: () => setSettings({ uiLanguage: null }) }, ...uiLanguages.map(({ code, name }) => ({ id: code, label: name, pick: () => setSettings({ uiLanguage: code }) }))]
  return (
    <PhoneSheet title={title} onClose={onClose} done={choice === 'colors' || choice === 'mode'}>
      {(explain || choice === 'colors') && <ReadingScene native={native} />}
      {choice === 'mode' ? (
        <DisplayModes native={native} />
      ) : choice === 'colors' ? (
        <ThemeColorPicker />
      ) : (
        <>
          {choices.map(({ id, label, pick }) => {
            const selected = id === (explain ? native : (ui ?? 'system'))
            return (
              <Option
                key={id}
                data-testid={partOf.option(explain ? ids.settings.nativeLanguage : ids.settings.language)}
                data-id={id}
                aria-pressed={selected}
                onClick={() => {
                  pick()
                  onClose()
                }}
              >
                {label}
                {selected && <PhoneIcon name="ok" size={19} />}
              </Option>
            )
          })}
          <PhoneNote>{t(explain ? 'phone.explainHint' : 'phone.languageHint')}</PhoneNote>
        </>
      )}
    </PhoneSheet>
  )
}
