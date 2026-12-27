import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { nativeLanguages } from '@yuibook/languages'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, nativeOf, type ResultView, resolveResult, type Sentence, useData, useNativeLang, withSentence } from '../../data/index.ts'
import { answering } from '../../engine/explain/index.ts'
import { paths } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { enterAnimation, fadeBelow, role, typeSize } from '../../theme/index.ts'
import { Button, FootNote, IconButton, useBackLayers } from '../../ui/index.ts'
import { useAutoAsk, useConnected, useExplain } from '../explain/index.ts'
import { NoteAndTags, useIsSaved } from '../saving/index.ts'
import { AskForm } from './AskForm.tsx'
import { Part, TwoColumns } from './Cards.tsx'
import { FollowUps } from './FollowUps.tsx'
import { Home } from './Home.tsx'
import { ResultHeader } from './ResultHeader.tsx'
import { Explanation, GrammarSection, Parts, Related, Senses, Sources, Surroundings } from './ResultSections.tsx'
import { StandaloneLookup } from './StandaloneLookup.tsx'
import { lookup, useLookup } from './store.ts'
import { useCard, type Whole } from './useWhole.ts'
import { OtherLanguages, Waiting } from './Waiting.tsx'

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
  '&::after': fadeBelow('var(--ground)', -12),
  '& > .space': { flex: 1, minWidth: 0 },
  // 收藏的详情：标题和解释语言在一起，下面直接就是内容
  '& > .title': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    minHeight: 44,
    alignContent: 'center',
    '& > strong': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600 },
    '& > small': { fontSize: typeSize.caption, lineHeight: '18px', color: role('on-surface-variant') },
    '&:first-child': { marginLeft: 'calc(8px + var(--title-inset, 0px))' },
  },
  [theme.breakpoints.down('sm')]: { padding: '8px 0' },
}))
/** 笔记有两份时放在最前面，和下面的内容对齐 */
const Conflict = styled('div')({ padding: '4px var(--columns-pad,0) 28px' })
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

/** 一个结果。writing 是还在写，写到哪里看到哪里 */
function Result({ whole, writing = false }: { whole: Whole; writing?: boolean }) {
  const { t } = useTranslation('favorites')
  const { r } = whole
  const saved = useIsSaved(r.draft)
  const favorite = r.ref.type === 'favorite'
  const conflict = useData((s) => !!s.records.notes.get(r.draft.id)?.others?.length)
  const notes = saved && (
    <Part title={t('note.title')}>
      <NoteAndTags key={r.draft.id} draft={r.draft} />
    </Part>
  )
  const full = r.kind === 'sentence' || r.kind === 'image'
  return (
    <div data-testid={ids.lookup.result} data-id={r.query} data-kind={r.kind} data-state={writing || whole.asking ? 'waiting' : 'done'}>
      {conflict && <Conflict>{notes}</Conflict>}
      <ResultHeader whole={whole} writing={writing} />
      {!writing && whole.meaning === 'none' && r.query && <OtherLanguages query={r.query} native={nativeOf(r)} />}
      <TwoColumns
        main={
          <>
            {favorite && <Sources r={r} />}
            {!full && <Parts r={r} />}
            {!full && whole.trouble !== 'key' && <Senses whole={whole} />}
            {!full && favorite && !conflict && notes}
            {!favorite && <Sources r={r} />}
            {!full && whole.trouble === 'key' && <Senses whole={whole} />}
            <Surroundings r={r} />
          </>
        }
        aside={
          <>
            {!full && <GrammarSection r={r} />}
            {!full && <Explanation r={r} />}
            <Related r={r} />
            {!writing && <FollowUps r={r} />}
            {!full && !favorite && !conflict && notes}
          </>
        }
      />
    </div>
  )
}
const plain = { asking: false, slow: false, trouble: null, offer: false, ask: () => undefined }
const Card = ({ r }: { r: ResultView }) => (
  <Result
    whole={useCard(
      r,
      useLookup((s) => s.localOnly),
    )}
  />
)
/** 书里的一句。没有解释过就去问，收藏里的只是翻看，点了才问 */
function BookSentence({ r, book, s }: { r: ResultView; book: Book; s: Sentence }) {
  const [wanted, setWanted] = useState(r.ref.type !== 'favorite' && !useLookup.getState().localOnly)
  const auto = useAutoAsk(
    useLookup((state) => state.turn),
    book,
  )
  const ex = useExplain(book, s, !auto ? 'paused' : wanted ? 'look' : 'still')
  const connected = useConnected()
  const now = withSentence(r, ex.s)
  return <Result whole={{ r: now, asking: ex.asking, slow: ex.slow, trouble: ex.trouble, offer: (!wanted || !auto) && !now.meaning && !ex.trouble && !ex.asking && connected === true, ask: () => (wanted || !auto ? ex.retry() : setWanted(true)), meaning: now.meaning ? 'here' : ex.asking ? 'waiting' : 'none' }} />
}
function Shown({ r }: { r: ResultView }) {
  const s = r.kind === 'sentence' ? r.place?.book.sentences[r.place.index] : undefined
  if (r.place && s) return <BookSentence r={r} book={r.place.book} s={s} />
  if (r.kind === 'sentence' || r.kind === 'image') return <Result whole={{ ...plain, r, meaning: 'here' }} />
  return <Card r={r} />
}
/** 打字、图片问的：还没有写出东西时说正在查，写出来一点看一点 */
function Asked({ book }: { book: Book | undefined }) {
  const { key, status } = useLookup()
  const part = useStore(answering, (all) => (key && status === 'waiting' ? all[key]?.part : undefined))
  const state = useData((s) => s)
  const r = part?.meaning ? resolveResult(state, { type: 'free', result: part }) : null
  return r ? <Result whole={{ ...plain, r, asking: true, meaning: 'here' }} writing /> : <Waiting book={book} />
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
  const from = useLookup((s) => s.from)
  const fromFavorites = place === 'page' && from === paths.favorites
  if (place === 'page' && !fromFavorites) return <StandaloneLookup r={r} book={book} {...(onBack ? { onBack } : {})} />
  return <SharedLookupView r={r} place={place} book={book} fromFavorites={fromFavorites} {...(onBack ? { onBack } : {})} {...(onClose ? { onClose } : {})} />
}

function SharedLookupView({ r, place, book, fromFavorites, onBack, onClose }: LookupViewProps & { fromFavorites: boolean }) {
  const { t } = useTranslation(['lookup', 'favorites'])
  const status = useLookup((s) => s.status)
  const depth = useLookup((s) => s.pile.length)
  const direct = useLookup((s) => s.direct)
  const turn = useLookup((s) => s.turn)
  const [again, setAgain] = useState('')
  // 还在查、没有查到时，字留在输入框里，改一改就能再查
  const asking = useLookup((s) => (s.status === 'waiting' || s.status === 'error' ? s.query : ''))
  useEffect(() => setAgain(asking), [asking])
  const home = status === 'home' || (status === 'result' && !r)
  const back = () => {
    if (!lookup.back()) onBack?.()
  }
  useEffect(() => {
    if (!onClose || place === 'sheet') return
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.MuiModal-root:not(.MuiModal-hidden)')) return
      if (depth) lookup.back()
      else onClose()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [onClose, place, depth])
  // 按浏览器和手机的返回，和左上角的箭头一样一层层退
  useBackLayers(home ? 0 : place === 'pane' || direct ? depth : depth + 1, back)
  const preferred = useNativeLang()
  const native = useLookup((s) => s.native)
  const code = r ? nativeOf(r) : (native ?? (place === 'sheet' ? book?.record.explainLang : undefined) ?? preferred)
  const language = nativeLanguages.find((x) => x.code === code)?.label ?? code
  const source = place === 'sheet' && book?.record.explainLang === code ? t('bookLanguage', { language }) : r?.ref.type === 'favorite' || code !== preferred ? t('recordLanguage', { language }) : t('defaultLanguage', { language })
  // 刚打开时返回就是回到列表，只留一个。看深了以后，箭头退一步，另一个直接回到列表
  const close =
    onClose &&
    (place === 'sheet' ? (
      <Button testId={ids.lookup.close} onClick={onClose}>
        {t('toReading')}
      </Button>
    ) : fromFavorites ? (
      depth > 0 && (
        <Button testId={ids.lookup.close} onClick={onClose}>
          {t('toFavorites')}
        </Button>
      )
    ) : (
      <IconButton testId={ids.lookup.close} icon="close" label={t('close')} onClick={onClose} />
    ))
  const tiny = useMediaQuery('(max-width: 375px)')
  const titled = place === 'pane' || fromFavorites
  const languageNote = <small data-testid={ids.lookup.language}>{source}</small>
  // 换了内容才重新进场，收藏、写笔记、查好了的时候不动
  const key = home ? 'home' : turn
  return (
    <>
      {home ? (
        close && (
          <Top>
            <span className="space" />
            {close}
          </Top>
        )
      ) : (
        <Top>
          {(place !== 'pane' || depth > 0) && <IconButton testId={ids.lookup.back} icon="back" label={t('back')} onClick={back} />}
          {titled ? (
            <div className="space title">
              <strong>{t('favorites:detail')}</strong>
              {languageNote}
            </div>
          ) : place === 'page' ? (
            <AskForm value={again} onChange={setAgain} />
          ) : (
            <span className="space" />
          )}
          {fromFavorites &&
            !depth &&
            (tiny ? (
              <IconButton testId={ids.lookup.another} icon="ask" label={t('ask.other')} onClick={() => lookup.home()} />
            ) : (
              <Button testId={ids.lookup.another} icon="ask" onClick={() => lookup.home()}>
                {t('ask.other')}
              </Button>
            ))}
          {close}
        </Top>
      )}
      <Body key={key} data-still={place === 'sheet' ? '' : undefined}>
        {!home && !titled && <FootNote sx={{ mb: 1 }}>{languageNote}</FootNote>}
        {home ? <Home book={book} sheet={place === 'sheet'} /> : status === 'result' && r ? <Shown key={r.ref.type === 'favorite' ? r.ref.id : `${r.kind}/${r.query}`} r={r} /> : <Asked book={book} />}
      </Body>
    </>
  )
}
