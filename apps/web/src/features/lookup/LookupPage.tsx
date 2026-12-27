import { styled } from '@mui/material/styles'
import type { ComponentType } from 'react'
import { useNavigate } from 'react-router'
import { faceOf, useCurrentBook } from '../../data/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { PHONE_TABS_SPACE, phonePaper, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP } from '../../theme/index.ts'
import { Page, usePageColors } from '../../ui/index.ts'
import { LookupView, useShownResult } from './LookupView.tsx'
import { type PhoneTextProps, PhoneTextSlot } from './StandaloneLookup.tsx'
import { lookupScroll, useLookup } from './store.ts'
import { ResultPlace } from './useOpenResult.ts'

/** 独立查询页的外框：手机端为底栏和播放条让出底部高度，宽屏铺满工作区 */
const StandaloneFrame = styled('div')(({ theme }) => ({
  height: '100%',
  width: '100%',
  paddingTop: SAFE_TOP,
  paddingLeft: SAFE_LEFT,
  paddingRight: SAFE_RIGHT,
  paddingBottom: 'var(--bar-space, 0px)',
  background: role('surface'),
  color: role('on-surface'),
  [theme.breakpoints.down('sm')]: {
    background: phonePaper(264),
    height: `calc(100% - ${PHONE_TABS_SPACE} - var(--bar-space, 0px))`,
    paddingBottom: 0,
  },
}))

export function LookupPage({ textDetail }: { textDetail: ComponentType<PhoneTextProps> }) {
  const book = useCurrentBook()
  const r = useShownResult()
  const navigate = useNavigate()
  const favorite = useLookup((s) => s.from === paths.favorites)
  const depth = useLookup((s) => s.pile.length)
  const close = () => void navigate(-1 - depth)
  const worn = r?.place?.book ?? book
  usePageColors(worn && faceOf(worn).look)
  if (favorite)
    return (
      <Page testId={ids.lookup.page} scrollRef={lookupScroll}>
        <ResultPlace value="here">
          <LookupView r={r} place="page" book={book} onBack={() => void navigate(-1)} onClose={close} />
        </ResultPlace>
      </Page>
    )
  return (
    <StandaloneFrame data-testid={ids.lookup.page} data-state="ready">
      <ResultPlace value="here">
        <PhoneTextSlot value={textDetail}>
          <LookupView r={r} place="page" book={book} onBack={() => void navigate(-1)} />
        </PhoneTextSlot>
      </ResultPlace>
    </StandaloneFrame>
  )
}
