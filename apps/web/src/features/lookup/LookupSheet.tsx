import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { phonePaper, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, seedForThemeColor } from '../../theme/index.ts'
import { SidePanel, usePopupColors, useThemeColorPreview, wornStyle } from '../../ui/index.ts'
import { LookupView, useShownResult } from './LookupView.tsx'
import { StandaloneLookup } from './StandaloneLookup.tsx'
import { lookupScroll, useLookup } from './store.ts'
import { ResultPlace } from './useOpenResult.ts'

const Inner = styled('div')(({ theme }) => ({ padding: '12px 20px 48px', [theme.breakpoints.down('sm')]: { padding: '20px 16px 48px' } }))

const PhoneSurface = styled('div')({
  ...phonePaper(264),
  height: '100%',
  padding: `0 ${SAFE_RIGHT} ${SAFE_BOTTOM} ${SAFE_LEFT}`,
})

/** 阅读时查东西：从右边滑出来，书还在后面。手机上从下面升起来 */
export function LookupSheet({ book, open, onClose }: { book: Book; open: boolean; onClose(): void }) {
  const { t } = useTranslation('lookup')
  const r = useShownResult()
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  // 工具栏查询复用手机查询页。直接点词或选字进入时，仍沿用原来的一步返回。
  const direct = useLookup((s) => s.direct)
  const phoneSearch = phone && !direct
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const look = faceOf(r?.place?.book ?? book).look
  const manualSeed = seedForThemeColor(previewColor ?? themeColor)
  return (
    <ResultPlace value="here">
      <SidePanel open={open} onClose={onClose} testId={ids.lookup.sheet} label={t('title')} style={{ ...wornStyle(manualSeed ? { ...look, seed: manualSeed } : look), ...usePopupColors() }} scrollRef={phoneSearch ? null : lookupScroll}>
        {phoneSearch ? (
          <PhoneSurface>
            <StandaloneLookup r={r} book={book} onBack={onClose} onReturnToBook={onClose} />
          </PhoneSurface>
        ) : (
          <Inner>
            <LookupView r={r} place="sheet" book={book} onBack={onClose} onClose={onClose} />
          </Inner>
        )}
      </SidePanel>
    </ResultPlace>
  )
}
