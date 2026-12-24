import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { SidePanel, wornStyle } from '../../ui/index.ts'
import { LookupView, useShownResult } from './LookupView.tsx'
import { lookupScroll } from './store.ts'
import { ResultPlace } from './useOpenResult.ts'

const Inner = styled('div')(({ theme }) => ({ padding: '12px 20px 48px', [theme.breakpoints.down('sm')]: { padding: '20px 16px 48px' } }))

/** 阅读时查东西：从右边滑出来，书还在后面。手机上从下面升起来 */
export function LookupSheet({ book, open, onClose }: { book: Book; open: boolean; onClose(): void }) {
  const { t } = useTranslation('lookup')
  const r = useShownResult()
  return (
    <ResultPlace value="here">
      <SidePanel open={open} onClose={onClose} testId={ids.lookup.sheet} label={t('title')} style={wornStyle(faceOf(r?.place?.book ?? book).look)} scrollRef={lookupScroll}>
        <Inner>
          <LookupView r={r} place="sheet" book={book} onBack={onClose} onClose={onClose} />
        </Inner>
      </SidePanel>
    </ResultPlace>
  )
}
