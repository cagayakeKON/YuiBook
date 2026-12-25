import { useNavigate } from 'react-router'
import { faceOf, useCurrentBook } from '../../data/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { Page, usePageColors } from '../../ui/index.ts'
import { LookupView, useShownResult } from './LookupView.tsx'
import { lookupScroll, useLookup } from './store.ts'
import { ResultPlace } from './useOpenResult.ts'

export function LookupPage() {
  const book = useCurrentBook()
  const r = useShownResult()
  const navigate = useNavigate()
  const favorite = useLookup((s) => s.from === paths.favorites)
  const depth = useLookup((s) => s.pile.length)
  const close = () => void navigate(-1 - depth)
  const worn = r?.place?.book ?? book
  usePageColors(worn && faceOf(worn).look)
  return (
    <Page testId={ids.lookup.page} scrollRef={lookupScroll}>
      <ResultPlace value="here">
        <LookupView r={r} place="page" book={book} onBack={() => void navigate(-1)} {...(favorite ? { onClose: close } : {})} />
      </ResultPlace>
    </Page>
  )
}
