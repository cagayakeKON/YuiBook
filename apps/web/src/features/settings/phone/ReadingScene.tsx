import { styled } from '@mui/material/styles'
import { type NativeCode, readingPreview } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { setSettings, useCurrentBook, useSettings } from '../../../data/index.ts'
import { ids } from '../../../testids.ts'
import { colorVars, corner, DEFAULT_SEED, elevation, role, seedForThemeColor, typeSize } from '../../../theme/index.ts'
import { BookText, Pressable, usePageLook } from '../../../ui/index.ts'
import { PhoneIcon } from './icons.tsx'

const Sample = styled('div')({
  padding: '12px 16px',
  background: `color-mix(in srgb, ${role('primary-container')} 48%, ${role('paper')})`,
  color: role('on-surface'),
  borderRadius: corner.control,
  marginBottom: 10,
  lineHeight: '23px',
  fontSize: typeSize.bodySmall,
  '& > p:first-of-type': { fontSize: typeSize.titleSmall, color: role('primary'), lineHeight: '30px', fontWeight: 550 },
})

/** 与宽屏共用本地例句。取色和对照语言时才显示，不占用首页。 */
export function ReadingScene({ native }: { native: NativeCode }) {
  const { t } = useTranslation('settings')
  return (
    <Sample data-testid={ids.settings.preview} aria-label={t('phone.previewLabel')} role="group" aria-live="polite">
      <BookText as="p" lang="ja">
        {readingPreview.original}
      </BookText>
      <p lang={native}>{readingPreview.meanings[native]}</p>
    </Sample>
  )
}

const Choices = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  alignItems: 'start',
  gap: 14,
  padding: '10px 5px 4px',
})
const Choice = styled(Pressable)({
  '&&': {
    display: 'grid',
    width: '100%',
    gap: 10,
    textAlign: 'center',
    fontSize: typeSize.caption,
    lineHeight: '20px',
    color: role('on-surface-variant'),
    overflowWrap: 'anywhere',
  },
  '&[aria-pressed=true]': { color: role('primary'), fontWeight: 600 },
  '&.Mui-focusVisible': { outline: `2px solid ${role('primary')}`, outlineOffset: 5 },
  '& .sample': {
    position: 'relative',
    display: 'block',
    height: 98,
    borderRadius: corner.compactControl,
    boxShadow: elevation.low,
    border: `1px solid ${role('outline-variant')}`,
  },
  '&[aria-pressed=true] .sample': { outline: `2px solid ${role('primary')}`, outlineOffset: 2 },
  '& .check': {
    position: 'absolute',
    right: -4,
    top: -5,
    width: 20,
    height: 20,
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    color: role('on-primary'),
    background: role('primary'),
    boxShadow: `0 0 0 2px ${role('paper')}`,
  },
})

const MiniPage = styled('span')({
  position: 'absolute',
  inset: 0,
  display: 'grid',
  alignContent: 'center',
  gap: 4,
  padding: '5px 3px',
  borderRadius: 'inherit',
  background: role('paper'),
  color: role('on-surface'),
  fontWeight: 500,
  '&[data-half]': { clipPath: 'polygon(54% 0,100% 0,100% 100%,46% 100%)' },
  '&::before, &::after': {
    content: '""',
    display: 'block',
    height: 3,
    background: role('outline-variant'),
    borderRadius: corner.tick,
    margin: '2px 8px',
  },
  '&::after': { width: '48%' },
  '& > span': { color: role('primary'), fontSize: typeSize.captionSmall, lineHeight: '20px' },
  '& > small': { fontSize: typeSize.labelTiny, lineHeight: '15px' },
})

function Page({ native, dark, half, colors }: { native: NativeCode; dark: boolean; half?: boolean; colors: ReturnType<typeof colorVars> }) {
  return (
    <MiniPage style={{ ...colors, colorScheme: dark ? 'dark' : 'light' }} data-half={half || undefined}>
      <BookText lang="ja">{readingPreview.original}</BookText>
      <small lang={native}>{readingPreview.meanings[native]}</small>
    </MiniPage>
  )
}

export function DisplayModes({ native }: { native: NativeCode }) {
  const { t } = useTranslation('settings')
  const { theme, themeColor } = useSettings()
  const book = useCurrentBook()
  const look = usePageLook((s) => s.look)
  // 已注册的颜色变量在根节点解析深浅。让每张样张在自己的 color-scheme 里重新取色。
  const colors = colorVars(seedForThemeColor(themeColor) ?? look?.seed ?? book?.record.look.seed ?? DEFAULT_SEED, ['primary', 'paper'])
  return (
    <Choices
      role="group"
      aria-label={t('phone.themeLabel')}
      onKeyDown={(event) => {
        const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
        if (!delta) return
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        const index = buttons.indexOf(event.target as HTMLButtonElement)
        if (index < 0) return
        event.preventDefault()
        const next = buttons[(index + delta + buttons.length) % buttons.length]
        next?.focus()
        next?.click()
      }}
    >
      {(['system', 'light', 'dark'] as const).map((option) => (
        <Choice key={option} data-testid={ids.settings.theme} data-id={option} aria-pressed={theme === option} onClick={() => setSettings({ theme: option })}>
          <span className="sample" aria-hidden="true">
            <Page colors={colors} native={native} dark={option === 'dark'} />
            {option === 'system' && <Page colors={colors} native={native} dark half />}
            {theme === option && (
              <span className="check">
                <PhoneIcon name="ok" size={15} />
              </span>
            )}
          </span>
          {t(option)}
        </Choice>
      ))}
    </Choices>
  )
}
