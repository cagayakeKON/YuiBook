import { styled } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type ResultView, resolveResult, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { enterAnimation } from '../../theme/index.ts'
import { IconButton, useBackLayers } from '../../ui/index.ts'
import { NoteAndTags, useIsSaved } from '../saving/index.ts'
import { AskForm } from './AskForm.tsx'
import { Part, TwoColumns } from './Cards.tsx'
import { FollowUps } from './FollowUps.tsx'
import { Home } from './Home.tsx'
import { ResultHeader } from './ResultHeader.tsx'
import { Explanation, GrammarSection, Parts, Related, Senses, Sources, Surroundings } from './ResultSections.tsx'
import { lookup, useLookup } from './store.ts'
import { Waiting } from './Waiting.tsx'

/** 往下翻时，返回和输入框留在最上面 */
const Top = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  position: 'sticky',
  top: 0,
  zIndex: 5,
  margin: '0 0 12px -8px',
  padding: '4px 0',
  isolation: 'isolate',
  '&::before': { content: '""', position: 'absolute', inset: '-28px -12px 0', zIndex: -1, background: 'var(--ground)' },
  '& > .space': { flex: 1 },
  [theme.breakpoints.down('sm')]: { padding: '8px 0' },
}))
const Body = styled('div')({ animation: enterAnimation, '&[data-still]': { animation: 'none' } })

/** 现在看的结果。取消收藏以后，正在看的内容不会跟着消失 */
export function useShownResult(): ResultView | null {
  const ref = useLookup((s) => (s.status === 'result' ? s.ref : null))
  const state = useData((s) => s)
  const kept = useRef<{ ref: typeof ref; view: ResultView } | null>(null)
  const view = ref ? resolveResult(state, ref) : null
  if (ref && view) kept.current = { ref, view }
  return view ?? (ref && kept.current?.ref === ref ? kept.current.view : null)
}

function Result({ r }: { r: ResultView }) {
  const { t } = useTranslation('favorites')
  const saved = useIsSaved(r.draft.id)
  const whole = r.kind === 'sentence' || r.kind === 'image'
  return (
    <div data-testid={ids.lookup.result} data-id={r.query} data-kind={r.kind}>
      <ResultHeader r={r} />
      <TwoColumns
        main={
          <>
            <Parts r={r} />
            <Sources r={r} />
            <Senses r={r} />
            <Surroundings r={r} />
            {whole && <GrammarSection r={r} />}
          </>
        }
        aside={
          <>
            {!whole && <GrammarSection r={r} />}
            <Explanation r={r} />
            <Related r={r} />
            <FollowUps r={r} />
            {saved && (
              <Part title={t('note.title')}>
                <NoteAndTags key={r.draft.id} draft={r.draft} />
              </Part>
            )}
          </>
        }
      />
    </div>
  )
}

interface LookupViewProps {
  r: ResultView | null
  /** 画面、收藏的详情栏、阅读时的侧边面板 */
  place: 'page' | 'pane' | 'sheet'
  /** 没有结果时，用哪本书的样子 */
  book: Book | undefined
  onBack?(): void
  onClose?(): void
}
export function LookupView({ r, place, book, onBack, onClose }: LookupViewProps) {
  const { t } = useTranslation('lookup')
  const status = useLookup((s) => s.status)
  const depth = useLookup((s) => s.pile.length)
  const from = useLookup((s) => s.from)
  const [again, setAgain] = useState('')
  // 还在查、没有查到时，字留在输入框里，改一改就能再查
  const asking = useLookup((s) => (s.status === 'waiting' || s.status === 'error' ? s.query : ''))
  useEffect(() => setAgain(asking), [asking])
  const home = status === 'home' || (status === 'result' && !r)
  const back = () => {
    if (!lookup.back()) onBack?.()
  }
  // 按浏览器和手机的返回，和左上角的箭头一样一层层退
  useBackLayers(home || place === 'pane' ? 0 : place === 'page' && !from ? depth + 1 : depth, back)
  const close = onClose && <IconButton testId={ids.lookup.close} icon="close" label={t('close')} onClick={onClose} />
  // 换了内容才重新进场，收藏、写笔记时不动
  const key = home ? 'home' : status === 'result' ? `${depth}/${r?.kind}/${r?.query}` : 'waiting'
  return (
    <>
      {home
        ? close && (
            <Top>
              <span className="space" />
              {close}
            </Top>
          )
        : (place !== 'pane' || depth > 0) && (
            <Top>
              <IconButton testId={ids.lookup.back} icon="back" label={t('back')} onClick={back} />
              {place === 'page' ? <AskForm value={again} onChange={setAgain} /> : <span className="space" />}
              {close}
            </Top>
          )}
      <Body key={key} data-still={place === 'sheet' ? '' : undefined}>
        {home ? <Home book={book} sheet={place === 'sheet'} /> : status === 'result' && r ? <Result r={r} /> : <Waiting book={book} />}
      </Body>
    </>
  )
}
