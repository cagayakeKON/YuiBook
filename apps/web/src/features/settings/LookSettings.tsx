import { styled } from '@mui/material/styles'
import { language, readingPreview } from '@yuibook/languages'
import { uiLanguages } from '@yuibook/locales'
import { useTranslation } from 'react-i18next'
import { type Settings, setSettings, useNativeLang, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, NativePick, Pick, Segmented } from '../../ui/index.ts'
import { PwaSettingsPanel, usePwa } from '../pwa/index.ts'
import { AppearancePreview } from './AppearancePreview.tsx'
import { Card, Group, Line } from './parts.tsx'
import { manage, showSection } from './store.ts'
import { ThemeColorPicker, useThemeColorDisplay, useThemeColorLabel } from './ThemeColorPicker.tsx'

const SYSTEM = 'system'
/** 换了解释语言，马上看到一句话会解释成什么样。和阅读时的例句一样，左边一条细线 */
const Preview = styled('div')({
  flex: '0 0 100%',
  order: 2,
  margin: '10px 0 2px',
  paddingLeft: 14,
  position: 'relative',
  '&::before': { content: '""', position: 'absolute', left: 0, top: 4, bottom: 4, width: 2, borderRadius: corner.joint, background: role('outline-variant') },
  '& > p': { fontSize: typeSize.body, lineHeight: '26px' },
  '& > p:first-of-type': { fontSize: typeSize.subtitle, fontWeight: 500 },
  '& > small': { display: 'block', marginTop: 2, fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant') },
})
/** 界面的语言和外观，解释用的语言。各管哪里，分开写。narrow 是手机上的快捷弹窗，保持原来的排法 */
export function LookSettings({ narrow, onOpenJobs }: { narrow: boolean; onOpenJobs?(): void }) {
  const { t } = useTranslation(['settings', 'pwa'])
  const native = useNativeLang()
  const { uiLanguage, theme } = useSettings()
  const { nativeShell } = usePwa()
  const { activeColor, isFollow } = useThemeColorDisplay()
  const activeLabel = useThemeColorLabel(activeColor)
  const colorStatus = isFollow ? t('themeColor.followBookHint') : activeLabel

  const languageLine = (
    <Line title={t('language')} hint={t('languageHint')}>
      <Pick testId={ids.settings.language} label={t('language')} value={uiLanguage ?? SYSTEM} onChange={(v) => setSettings({ uiLanguage: v === SYSTEM ? null : v })} groups={[{ options: [{ value: SYSTEM, label: t('followSystem') }, ...uiLanguages.map((l) => ({ value: l.code, label: l.name }))] }]} />
    </Line>
  )
  const themeLines = (
    <>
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
      <Line title={t('themeColor.label')}>
        <details>
          <summary data-testid={ids.settings.colors} style={{ cursor: 'pointer', paddingBlock: 12 }}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', marginInlineEnd: 6, background: role('primary') }} />
            <span data-testid={ids.settings.themeColorValue}>{colorStatus}</span>
          </summary>
          <ThemeColorPicker split />
        </details>
      </Line>
    </>
  )
  return (
    <>
      {narrow ? (
        <>
          <Group>{t('scope.app')}</Group>
          <Card>
            {languageLine}
            {themeLines}
          </Card>
        </>
      ) : (
        <>
          <Group>{t('scope.appearance')}</Group>
          <Card>
            <AppearancePreview native={native} />
            {themeLines}
          </Card>
          <Group>{t('scope.app')}</Group>
          <Card>{languageLine}</Card>
        </>
      )}
      <Group>{t('scope.explain')}</Group>
      <Card>
        <Line title={t('nativeLanguage')} hint={t('nativeHint')}>
          <NativePick testId={ids.settings.nativeLanguage} label={t('nativeLanguage')} value={native} onChange={(nativeLang) => setSettings({ nativeLang })} />
          {/* 宽屏的预览在最上面，解释语言换了也在那里看，不画两份 */}
          {narrow && (
            <Preview data-testid={ids.settings.preview} aria-live="polite">
              <BookText as="p" lang={language('ja')}>
                {readingPreview.original}
              </BookText>
              <p lang={native}>{readingPreview.meanings[native]}</p>
              <small>{t('preview.hint')}</small>
            </Preview>
          )}
        </Line>
        <Line title={t('bookLanguage')} hint={t('bookLanguageHint')} />
      </Card>
      {/* 安装和离线在宽屏上只有这一处入口。安卓 APK 里没有这回事 */}
      {(narrow || !nativeShell) && (
        <>
          <Group>{t('pwa:group')}</Group>
          <PwaSettingsPanel
            heading="h4"
            onOpenAccount={() => showSection('account')}
            onOpenCloud={() => {
              showSection('account')
              manage('cloud')
            }}
            onOpenJobs={onOpenJobs}
          />
        </>
      )}
    </>
  )
}
