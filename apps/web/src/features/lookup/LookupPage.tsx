import type { Theme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useLayoutEffect } from 'react'
import { useNavigate } from 'react-router'
import { faceOf, useCurrentBook } from '../../data/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { Page, usePageColors } from '../../ui/index.ts'
import { LookupView, useShownResult } from './LookupView.tsx'
import { SavedView } from './SavedView.tsx'
import { lookup, lookupScroll, useLookup } from './store.ts'
import { ResultPlace } from './useOpenResult.ts'

export function LookupPage() {
  const book = useCurrentBook()
  const r = useShownResult()
  const navigate = useNavigate()
  const favorite = useLookup((s) => s.from === paths.favorites)
  const depth = useLookup((s) => s.pile.length)
  const close = () => void navigate(-1 - depth)
  // 从收藏打开的，转成横屏以后放得下旁栏，就回到列表旁边接着看
  const wide = useMediaQuery((theme: Theme) => theme.breakpoints.up('md'))
  const beside = favorite && wide
  useLayoutEffect(lookup.arrive, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在变宽的那一刻换一次
  useLayoutEffect(() => {
    if (!beside) return
    lookup.handOver(paths.favorites)
    close()
  }, [beside])
  const worn = r?.place?.book ?? book
  usePageColors(worn && faceOf(worn).look)
  const back = () => void navigate(-1)
  return (
    <Page testId={ids.lookup.page} scrollRef={lookupScroll}>
      <ResultPlace value="here">{favorite ? <SavedView r={r} place="page" book={book} onBack={back} onClose={close} /> : <LookupView r={r} place="page" book={book} onBack={back} />}</ResultPlace>
    </Page>
  )
}
