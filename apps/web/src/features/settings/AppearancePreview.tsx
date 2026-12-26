import { styled } from '@mui/material/styles'
import { language, type NativeCode, readingPreview } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'

/** 和书架上摊开的书一样：左页是画，右页是正文 */
const Spread = styled('div')({ display: 'flex', minHeight: 128, overflow: 'hidden', background: role('paper'), color: role('on-surface') })
const Plate = styled('div')({
  position: 'relative',
  flex: 'none',
  width: 96,
  background: role('hero'),
  '& > svg': { position: 'absolute', inset: 0, width: '100%', height: '100%' },
  '&::after': { content: '""', position: 'absolute', inset: '0 0 0 auto', width: 14, background: 'linear-gradient(90deg,transparent,#0000003d)' },
  '@container pane (min-width:480px)': { width: 132 },
})
const Text = styled('div')({
  flex: 1,
  minWidth: 0,
  alignSelf: 'center',
  padding: '16px 18px 16px 22px',
  overflowWrap: 'anywhere',
  '& > p:first-of-type': { fontSize: typeSize.title, lineHeight: '34px' },
  // 译文的左边一条书的颜色，和阅读时的解释一样
  '& > p + p': { marginTop: 6, paddingLeft: 12, borderLeft: `2px solid ${role('primary')}`, fontSize: typeSize.body, lineHeight: '24px' },
  '& > small': { display: 'block', marginTop: 8, fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant') },
})

/** 雨停以后的一小页。深浅、主题色、解释语言换了马上看得到，全部取自主题和内置的例句，不请求 AI，也不下载 */
export function AppearancePreview({ native }: { native: NativeCode }) {
  const { t } = useTranslation('settings')
  return (
    <Spread data-testid={ids.settings.preview} role="group" aria-label={t('phone.previewLabel')}>
      <Plate aria-hidden="true">
        <svg viewBox="0 0 132 128" preserveAspectRatio="xMidYMax slice" focusable="false" aria-hidden="true">
          <circle cx="66" cy="64" r="22" fill={role('accent')} />
          <path d="M0 82H132V128H0z" fill={role('hero-2')} />
          <path d="M50 90h32M56 97h20M60 104h12" stroke={role('accent')} strokeWidth="2" strokeLinecap="round" opacity=".7" />
        </svg>
      </Plate>
      <Text aria-live="polite">
        <BookText as="p" lang={language('ja')}>
          {readingPreview.original}
        </BookText>
        <p lang={native}>{readingPreview.meanings[native]}</p>
        <small>{t('preview.hint')}</small>
      </Text>
    </Spread>
  )
}
