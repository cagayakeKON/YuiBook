import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { nativeLanguages } from '@yuibook/languages'
import { type ComponentType, createContext, memo, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, lookupId, nativeOf, type ResultView, resolveResult, type Sentence, screenOf, setSettings, useData, useNativeLang, withSentence } from '../../data/index.ts'
import { answering } from '../../engine/explain/index.ts'
import { useBookQuote } from '../../engine/quotes.ts'
import { deviceKind, shouldFocus } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { ellipsis, enterAnimation, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText, Icon, IconButton, Pick, useBackLayers, useWidth } from '../../ui/index.ts'
import { useAutoAsk, useConnected, useExplain } from '../explain/index.ts'
import { Passages, PhoneLookupHome, type SearchPosition } from './PhoneLookupHome.tsx'
import { CompactAskForm, HomeComposer } from './StandaloneComposer.tsx'
import { LandscapeArt, StandaloneExamples } from './StandaloneExamples.tsx'
import { AllHistoryView, HistoryRail, HistorySource, RecentHistoryCard } from './StandaloneHistory.tsx'
import { PhoneResultExtras, StandaloneFollowUpDock, StandaloneResultBody, TopActions, useStandaloneFollowUp } from './StandaloneResult.tsx'
import { StandaloneWaiting } from './StandaloneWaiting.tsx'
import { lookup, lookupScroll, useLookup } from './store.ts'
import { useCard, type Whole } from './useWhole.ts'

/** 独立查询容器至少这么宽才展示右侧历史栏，避免平板竖屏和分屏挤压正文列 */
export const STANDALONE_RAIL_MIN_WIDTH = 820

const Shell = styled('div')({
  '@media (max-width:599.95px)': { background: 'transparent' },
  display: 'flex',
  height: '100%',
  width: '100%',
  minHeight: 0,
  minWidth: 0,
  overflow: 'hidden',
  background: role('surface'),
  color: role('on-surface'),
})
const CenterMain = styled('main')({
  position: 'relative',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  container: 'lookup-main / inline-size',
  '@media (max-width:599.95px)': { background: 'transparent' },
  background: role('surface'),
  '&[data-scroll]': {
    display: 'block',
    overflowY: 'auto',
    scrollbarWidth: 'thin',
    scrollbarColor: `${role('outline-variant')} transparent`,
  },
})
const HomeFlow = styled('div')(({ theme }) => ({
  padding: '6px 16px 28px',
  [theme.breakpoints.up('sm')]: { padding: '14px 24px 36px' },
  [theme.breakpoints.up('lg')]: { padding: '16px 28px 40px' },
  '&[data-desktop]': {
    position: 'relative',
    isolation: 'isolate',
    paddingInline: 'max(28px, (100% - 1040px) / 2)',
  },
}))
const Skyline = styled('div')({
  position: 'absolute',
  inset: '0 0 auto',
  height: 224,
  overflow: 'hidden',
  zIndex: -1,
  pointerEvents: 'none',
  background: role('primary-container'),
  maskImage: 'linear-gradient(#000 46%, transparent 96%)',
  '& > svg': {
    position: 'absolute',
    right: 0,
    top: 0,
    width: 'clamp(538px, 58cqi, 680px)',
    height: 'auto',
    maskImage: 'linear-gradient(#000 66%, transparent)',
  },
})
const Passage = styled('figure')({
  margin: '0 2px 20px',
  maxWidth: '60%',
  '@media(max-width:1239px)': { maxWidth: '100%', margin: '6px 0 22px', color: role('on-surface'), '& > blockquote': { fontSize: typeSize.subtitle, lineHeight: 1.6, WebkitLineClamp: 4 } },
  color: role('on-primary-container'),
  '& > blockquote': {
    margin: 0,
    fontSize: typeSize.title,
    fontWeight: 600,
    lineHeight: '32px',
    ...lineClamp(2),
  },
  '& > figcaption': {
    marginTop: 6,
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    color: role('on-surface-variant'),
    ...lineClamp(1),
    '&::before': { content: '""', display: 'inline-block', width: 20, height: 1, marginRight: 8, verticalAlign: 'middle', background: 'currentColor' },
  },
})

/** 和书架摊开的那一页共用阅读位置，只取已载入的原文。 */
const BookQuote = memo(function BookQuote({ book }: { book: Book }) {
  const line = useBookQuote(book.id)
  if (!line) return null
  const chapter = book.chapterAt(line.index)?.title || book.section
  return (
    <Passage data-testid={ids.lookup.quote} lang={book.lang.code}>
      <BookText as="blockquote" lang={book.lang}>
        {line.text.trim()}
      </BookText>
      <figcaption>
        {book.title}
        {chapter && chapter !== book.title && ` · ${chapter}`}
      </figcaption>
    </Passage>
  )
})

const HomeTitleRow = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '6px 14px',
  minHeight: 56,
  padding: '8px 2px 10px',
  '& > h1': { fontSize: typeSize.heading, lineHeight: '36px', fontWeight: 700, letterSpacing: '.01em', color: role('on-surface') },
  [theme.breakpoints.up('sm')]: {
    minHeight: 68,
    padding: '10px 2px 14px',
    '& > h1': { fontSize: typeSize.headingMedium, lineHeight: '38px' },
  },
  '&[data-desktop]': {
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 16,
    padding: '0 2px 14px',
    '& > span': { paddingLeft: 16, borderLeft: `1px solid ${role('outline-variant')}` },
  },
}))
const LangBadge = styled('span')({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  '& > svg': { flex: 'none', width: 17, height: 17 },
})
const ResultTopBar = styled('div')({
  '& > .back-to-book': { order: 2 },
  '& > .pinned': { ...ellipsis, flex: 1, textAlign: 'left', order: 0, minWidth: 0, paddingInline: 4, height: 44, color: role('on-surface'), fontSize: typeSize.subtitle, fontWeight: 600, background: 'none', border: 0, cursor: 'pointer' },
  '&:has(.pinned) > .source': { display: 'none' },
  '&:has(.pinned) > :nth-child(n+3):not(.pinned)': { order: 1 },
  '@media (max-width:599.95px)': { background: 'var(--phone-header, transparent)', gap: 0, padding: '7px 10px', minHeight: 60, '& > .source': { flex: 1, minWidth: 0, paddingInline: '4px 7px', ...ellipsis, fontSize: typeSize.caption, color: role('on-surface-variant') } },
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 16px 8px 6px',
  background: role('surface'),
  '@container lookup-main (min-width: 560px)': { padding: '14px 24px 10px 14px' },
})
const CompactDisclosure = styled('p')({
  flex: 'none',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 6,
  margin: '0 18px 8px',
  '@container lookup-main (min-width: 560px)': { margin: '0 26px 8px' },
  fontSize: typeSize.labelSmall,
  lineHeight: '18px',
  color: role('on-surface-variant'),
  '& > svg': { flex: 'none', marginTop: 2 },
})
const ResultScroll = styled('div')({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  scrollbarColor: `${role('outline-variant')} transparent`,
  padding: '2px 16px 24px',
  '@media (max-width:599.95px)': { '&&': { padding: '0 clamp(19px,6.4vw,30px) 24px' } },
  animation: enterAnimation,
  '@container lookup-main (min-width: 560px)': { padding: '4px 24px 28px' },
})
const ResultLangRow = styled('div')({
  display: 'flex',
  alignItems: 'center',
  margin: '0 2px 8px',
  '& > span': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    fontSize: typeSize.labelSmall,
    lineHeight: '18px',
    color: role('on-surface-variant'),
  },
})
const RightRail = styled('section')({
  flex: 'none',
  width: 'clamp(256px, 24%, 332px)',
  height: '100%',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  scrollbarColor: `${role('outline-variant')} transparent`,
  borderLeft: `1px solid color-mix(in srgb, ${role('outline-variant')} 75%, transparent)`,
  background: `color-mix(in srgb, ${role('paper')} 36%, ${role('surface')})`,
  padding: '14px 12px 24px',
})

const plain = { asking: false, slow: false, trouble: null, offer: false, ask: () => undefined }

/** 独立查询详情只共享学习内容，页面导航和操作始终由查询页负责。 */
export interface PhoneTextProps {
  result: ResultView
  wide?: boolean
  study: Whole['study']
  children: ReactNode
}
export const PhoneTextSlot = createContext<ComponentType<PhoneTextProps> | null>(null)
type Presentation = { whole: Whole; writing?: boolean; header: ReactNode; scrollRef(el: HTMLElement | null): void }
function ResultWithDock(props: Presentation) {
  const { whole, header, scrollRef, writing } = props
  const { r } = whole
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const TextDetail = useContext(PhoneTextSlot)
  const { t } = useTranslation('favorites')
  const [pinned, setPinned] = useState(false)
  if (!phone || writing || r.kind === 'image' || r.kind === 'sentence' || !TextDetail) return <WithComposer {...props} />
  return (
    <>
      <ResultTopBar>
        {header}
        <TopActions r={r} hideSpeak inBar />
        {pinned && (
          <button type="button" data-testid={ids.lookup.resultTop} aria-label={t('study.top', { text: r.query })} className="pinned" onClick={() => lookupScroll.current?.scrollTo({ top: 0 })}>
            {r.query}
          </button>
        )}
      </ResultTopBar>
      <ResultScroll data-phone-study="" data-word-scroll="" ref={scrollRef} onScroll={(e) => setPinned(e.currentTarget.scrollTop > 109)} sx={{ padding: '0 clamp(19px,6.4vw,30px) 24px', scrollPaddingBlock: '16px 30px' }}>
        <div data-testid={ids.lookup.result} data-id={r.query} data-kind={r.kind} data-state={whole.asking ? 'waiting' : 'done'}>
          <TextDetail result={r} study={whole.study}>
            <PhoneResultExtras whole={whole} />
          </TextDetail>
        </div>
      </ResultScroll>
    </>
  )
}

function WithComposer({ whole, writing = false, header, scrollRef }: Presentation) {
  const TextDetail = useContext(PhoneTextSlot)
  const followUp = useStandaloneFollowUp(whole.r)
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm')) && !writing
  return (
    <>
      {phone && (
        <ResultTopBar>
          {header}
          <TopActions r={whole.r} hideSpeak inBar />
        </ResultTopBar>
      )}
      <ResultScroll ref={scrollRef}>
        {!phone && header}
        <StandaloneResultBody
          whole={whole}
          writing={writing}
          followUp={followUp}
          study={
            !phone && !writing && TextDetail && whole.study && whole.r.kind === 'word' ? (
              <TextDetail wide result={whole.r} study={whole.study}>
                {null}
              </TextDetail>
            ) : null
          }
        />
      </ResultScroll>
      {!writing && <StandaloneFollowUpDock r={whole.r} state={followUp} />}
    </>
  )
}

function StandaloneCard({ r, header, scrollRef }: { r: ResultView; header: ReactNode; scrollRef(el: HTMLElement | null): void }) {
  const whole = useCard(
    r,
    useLookup((s) => s.localOnly),
  )
  return <ResultWithDock whole={whole} header={header} scrollRef={scrollRef} />
}

function StandaloneBookSentence({ r, book, s, header, scrollRef }: { r: ResultView; book: Book; s: Sentence; header: ReactNode; scrollRef(el: HTMLElement | null): void }) {
  const [wanted, setWanted] = useState(r.ref.type !== 'favorite' && !useLookup.getState().localOnly)
  const auto = useAutoAsk(
    useLookup((state) => state.turn),
    book,
  )
  const ex = useExplain(book, s, !auto ? 'paused' : wanted ? 'look' : 'still')
  const connected = useConnected()
  const now = withSentence(r, ex.s)
  const whole: Whole = {
    r: now,
    asking: ex.asking,
    slow: ex.slow,
    trouble: ex.trouble,
    offer: (!wanted || !auto) && !now.meaning && !ex.trouble && !ex.asking && connected === true,
    ask: () => (wanted || !auto ? ex.retry() : setWanted(true)),
    meaning: now.meaning ? 'here' : ex.asking ? 'waiting' : 'none',
  }
  return <ResultWithDock whole={whole} header={header} scrollRef={scrollRef} />
}

function StandaloneShown({ r, header, scrollRef }: { r: ResultView; header: ReactNode; scrollRef(el: HTMLElement | null): void }) {
  const s = r.kind === 'sentence' ? r.place?.book.sentences[r.place.index] : undefined
  if (r.place && s) return <StandaloneBookSentence r={r} book={r.place.book} s={s} header={header} scrollRef={scrollRef} />
  if (r.kind === 'sentence' || r.kind === 'image') return <ResultWithDock whole={{ ...plain, r, meaning: 'here' }} header={header} scrollRef={scrollRef} />
  return <StandaloneCard r={r} header={header} scrollRef={scrollRef} />
}

function StandaloneAsked({ book, header, scrollRef }: { book: Book | undefined; header: ReactNode; scrollRef(el: HTMLElement | null): void }) {
  const { key, status } = useLookup()
  const part = useStore(answering, (all) => (key && status === 'waiting' ? all[key]?.part : undefined))
  const state = useData((s) => s)
  const r = part?.meaning ? resolveResult(state, { type: 'free', result: part }) : null
  if (r) return <ResultWithDock whole={{ ...plain, r, asking: true, meaning: 'here' }} writing header={header} scrollRef={scrollRef} />
  return (
    <ResultScroll ref={scrollRef}>
      {header}
      <StandaloneWaiting book={book} />
    </ResultScroll>
  )
}

interface StandaloneLookupProps {
  r: ResultView | null
  book: Book | undefined
  onBack?(): void
  onReturnToBook?(): void
}
/** 独立查询页与手机阅读器的手动查询共用首页、历史、结果与等待状态。 */
export function StandaloneLookup({ r, book, onBack, onReturnToBook }: StandaloneLookupProps) {
  const reading = book && onReturnToBook ? { book, close: onReturnToBook } : undefined
  const { t } = useTranslation('lookup')
  const status = useLookup((s) => s.status)
  const depth = useLookup((s) => s.pile.length)
  const direct = useLookup((s) => s.direct)
  const turn = useLookup((s) => s.turn)
  const native = useLookup((s) => s.native)
  const storeQuery = useLookup((s) => s.query)
  const asking = useLookup((s) => (s.status === 'waiting' || s.status === 'error' ? s.query : ''))
  const preferred = useNativeLang()
  const books = useData((s) => s.library.books)
  const [origin, filter] = useState('all')
  const source = origin.startsWith('book/') && !books.some((b) => 'book/' + b.id === origin) ? 'all' : origin

  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const position = useRef<SearchPosition>({ source: 'all', top: 0, limit: 40 })
  const [containerRef, measuredWidth] = useWidth()
  const wide = useMediaQuery((theme) => theme.breakpoints.up('lg'), { noSsr: true })
  const desktop = wide && screenOf(deviceKind()) === 'computer'
  const fallbackWide = typeof window !== 'undefined' && window.innerWidth >= 1000
  const showRail = measuredWidth > 0 ? measuredWidth >= STANDALONE_RAIL_MIN_WIDTH : fallbackWide

  const home = status === 'home' || (status === 'result' && !r)
  const [draft, setDraft] = useState(() => useLookup.getState().query)
  const [again, setAgain] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [compactFocused, setCompactFocused] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const lastHome = useRef(home)
  const newSearch = useRef(false)
  // 手机从历史或原句退回保留关键词与来源。重新搜索和外部快捷键才清空。
  // biome-ignore lint/correctness/useExhaustiveDependencies: turn 变化表示主动回到首页，需要重置为最新 storeQuery
  useEffect(() => {
    if (home && (!phone || lastHome.current || storeQuery || newSearch.current)) {
      setDraft(storeQuery)
      if (newSearch.current) {
        newSearch.current = false
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    }
    lastHome.current = home
  }, [home, turn, storeQuery, phone])
  useEffect(() => setAgain(asking), [asking])
  useEffect(() => {
    if (showRail || !home) setShowAll(false)
  }, [showRail, home])

  // 仅在实体键盘/鼠标设备上自动聚焦首页输入框；手机和平板不自动弹出软键盘
  // biome-ignore lint/correctness/useExhaustiveDependencies: 按 / 或 Ctrl+K 触发 lookup.home() 时 turn 递增，重新聚焦输入框
  useEffect(() => {
    if (home && !showAll && shouldFocus()) inputRef.current?.focus({ preventScroll: true })
  }, [home, showAll, turn])

  const back = useCallback(() => {
    if (!lookup.back()) onBack?.()
  }, [onBack])

  useBackLayers(home ? (showAll ? 1 : 0) : direct ? depth : depth + 1, home && showAll ? () => setShowAll(false) : back)

  useEffect(() => {
    if (!showAll) return
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.MuiModal-root:not(.MuiModal-hidden)')) return
      e.preventDefault()
      setShowAll(false)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [showAll])

  const setScrollEl = useCallback((el: HTMLElement | null) => {
    lookupScroll.current = el
  }, [])

  const code = r ? nativeOf(r) : (native ?? reading?.book.record.explainLang ?? preferred)
  const language = nativeLanguages.find((x) => x.code === code)?.label ?? code
  const languageSource = reading?.book.record.explainLang === code ? t('bookLanguage', { language }) : r?.ref.type === 'favorite' || code !== preferred ? t('recordLanguage', { language }) : t('explainIn', { language })
  const currentHistoryId = !home && status === 'result' && r ? lookupId(r.lang, r.query, r) : null

  const close = reading && <IconButton className="back-to-book" testId={ids.lookup.close} icon="close" label={t('toReading')} onClick={reading.close} />
  const phoneResult = phone && status === 'result' && !!r
  const resultHeader = phoneResult ? (
    <>
      <IconButton testId={ids.lookup.back} icon="back" label={t('back')} onClick={back} />
      <span className="source" data-testid={ids.lookup.language}>
        {r.place ? `${r.place.book.title} · ${language}` : languageSource}
      </span>
      <IconButton
        testId={ids.lookup.searchNew}
        icon="search"
        label={t('ask.other')}
        onClick={() => {
          newSearch.current = true
          position.current = { source: 'all', top: 0, limit: 40 }
          setDraft('')
          lookup.home()
        }}
      />
      {close}
    </>
  ) : (
    <>
      {!showRail && again.trim() && again.trim() !== asking.trim() && (
        <div style={{ marginBottom: 12 }}>
          <RecentHistoryCard
            query={again}
            hideEmpty
            onOpenAll={() => {
              lookup.home(again)
              setShowAll(true)
            }}
          />
        </div>
      )}
      <ResultLangRow>
        <span data-testid={ids.lookup.language}>
          <Icon name="translate" size={15} />
          {languageSource}
        </span>
      </ResultLangRow>
    </>
  )

  return (
    <HistorySource value={source}>
      <Shell ref={containerRef}>
        <CenterMain as={reading ? 'div' : 'main'} data-scroll={home && !phone && !showAll ? '' : undefined} ref={home && !showAll ? setScrollEl : undefined}>
          {home ? (
            phone ? (
              <PhoneLookupHome reading={reading} draft={draft} setDraft={setDraft} inputRef={inputRef} position={position} quote={book && <BookQuote book={book} />} />
            ) : showAll ? (
              <AllHistoryView query={draft} onBack={() => setShowAll(false)} onOpened={() => setShowAll(false)} />
            ) : (
              <HomeFlow data-testid={ids.lookup.home} data-desktop={desktop ? '' : undefined}>
                {desktop && (
                  <Skyline>
                    <LandscapeArt />
                  </Skyline>
                )}
                <HomeTitleRow data-desktop={desktop ? '' : undefined}>
                  <h1>{t('title')}</h1>
                  <LangBadge>
                    <Pick
                      testId={ids.lookup.language}
                      value={preferred}
                      label={t('explainIn', { language: nativeLanguages.find((l) => l.code === preferred)?.label ?? preferred })}
                      groups={[{ options: nativeLanguages.map((l) => ({ value: l.code, label: l.label })) }]}
                      onChange={(code) => setSettings({ nativeLang: nativeLanguages.find((l) => l.code === code)?.code ?? preferred })}
                    />
                  </LangBadge>
                </HomeTitleRow>
                {book && <BookQuote book={book} />}
                <HomeComposer value={draft} onChange={setDraft} inputRef={inputRef} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Icon name="clock" size={18} />
                  <Pick
                    testId={ids.lookup.source}
                    label={t('phone.source')}
                    value={source}
                    groups={[{ options: [{ value: 'all', label: t('phone.source') }, { value: 'text', label: t('phone.text') }, { value: 'image', label: t('phone.image') }, ...books.map((b) => ({ value: 'book/' + b.id, label: b.title }))] }]}
                    onChange={filter}
                  />
                </div>
                {!showRail && <RecentHistoryCard query={draft} onOpenAll={() => setShowAll(true)} />}
                {draft.trim() && source !== 'text' && source !== 'image' && <Passages key={draft + source} query={draft.trim()} source={source} />}
                <StandaloneExamples native={preferred} desktopHome={desktop} />
              </HomeFlow>
            )
          ) : (
            <>
              {!phoneResult && (
                <ResultTopBar>
                  <IconButton testId={ids.lookup.back} icon="back" size="medium" label={t('back')} onClick={back} />
                  <CompactAskForm value={again} onChange={setAgain} bookId={reading?.book.id ?? null} onFocusChange={setCompactFocused} />
                  {close}
                </ResultTopBar>
              )}
              {!phone && compactFocused && (
                <CompactDisclosure>
                  <Icon name="shield" size={14} />
                  <span>{t('ask.imageHint')}</span>
                </CompactDisclosure>
              )}
              {status === 'result' && r ? <StandaloneShown key={`${turn}:${r.ref.type === 'favorite' ? r.ref.id : `${r.kind}/${r.query}`}`} r={r} header={resultHeader} scrollRef={setScrollEl} /> : <StandaloneAsked key={turn} book={book} header={resultHeader} scrollRef={setScrollEl} />}
            </>
          )}
        </CenterMain>
        {showRail && (
          <RightRail aria-label={t('history.recent')}>
            <HistoryRail query={home ? draft : again.trim() === asking.trim() ? '' : again} currentId={currentHistoryId} />
          </RightRail>
        )}
      </Shell>
    </HistorySource>
  )
}
