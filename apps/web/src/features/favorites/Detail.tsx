import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { sourceKey, wordClass } from '@yuibook/shared'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, loadChapters, resolveResult, unread, useData, variants } from '../../data/index.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, typeSize, visuallyHidden, wordColors } from '../../theme/index.ts'
import { ActionMenu, BookText, IconButton, Marked, Pressable, Term, useMenu } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { FollowUps, SourceImage, StudyPanel } from '../lookup/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
import { PANE } from './columns.ts'
import { Excerpt } from './Excerpt.tsx'
import { Extras } from './Extras.tsx'
import { phonePaper, RULE } from './look.ts'
import { markedLine } from './markedLine.ts'
import { Noting } from './Noting.tsx'
import { ReviewFlag } from './Review.tsx'
import { usePager } from './usePager.ts'
import { useRowActions } from './useRowActions.ts'
import { useWordPlaces, WordPlaces } from './WordPlaces.tsx'
import { Group, WordStudy } from './WordStudy.tsx'

/** 宽的时候在列表右边；窄的时候盖住整个画面。是同一个元素，转过屏幕时正在写的不会丢 */
const Root = styled('section')({
  flex: 'none',
  display: 'flex',
  flexDirection: 'column',
  width: `clamp(${PANE.least}px,${PANE.share * 100}%,${PANE.most}px)`,
  marginLeft: PANE.gap,
  overflow: 'hidden',
  borderRadius: `${corner.panel}px ${corner.panel}px 0 0`,
  background: role('paper'),
  color: role('on-surface'),
  outline: 'none',
  '&[data-phone-study]': {
    ...phonePaper(325),
    // 只有正文滚动。展开释义、定位输入框时，浏览器不能把顶栏一起滚走。
    overflow: 'clip',
    paddingInline: `${SAFE_LEFT} ${SAFE_RIGHT}`,
    '& > header': {
      background: 'var(--phone-header, transparent)',
      minHeight: `calc(58px + ${SAFE_TOP})`,
      paddingInline: 12,
      border: 0,
      gap: 3,
      '& .name': visuallyHidden,
      '& small': { margin: 0, fontSize: typeSize.caption, textAlign: 'center', minWidth: 47, color: role('on-surface-variant') },
      '& small b': { fontSize: typeSize.body, color: role('on-surface') },
      '& .pinned + small': visuallyHidden,
      '& > button:last-child svg': { transform: 'rotate(90deg)' },
      '& .pinned': { minHeight: 44, minWidth: 44, justifyContent: 'center', maxWidth: '38%', display: 'flex', alignItems: 'center', fontSize: typeSize.subtitle, fontWeight: 600, '& span': ellipsis },
    },
  },
  '&[data-full]': { position: 'absolute', zIndex: 2, inset: 0, width: 'auto', marginLeft: 0, borderRadius: 0 },
})
const Bar = styled('header')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 54,
  padding: '0 7px 0 18px',
  borderBottom: `1px solid ${RULE}`,
  // 放不下时先省略这几个字，第几条一直看得全
  '& > .name': { ...ellipsis, margin: 0, fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 600 },
  '& > small': { flex: 'none', marginLeft: 6, fontSize: typeSize.captionSmall, color: role('on-surface-variant'), whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  '& > i': { flex: 1 },
  '& > button': { flex: 'none' },
  '[data-full] > &': { paddingTop: SAFE_TOP, minHeight: `calc(54px + ${SAFE_TOP})`, paddingLeft: 4 },
})
const Body = styled('div')({ flex: 1, minHeight: 0, padding: '0 21px 24px', overflow: 'hidden auto', overscrollBehavior: 'contain', scrollbarWidth: 'thin', scrollbarColor: `${role('outline-variant')} transparent`, scrollPaddingBlock: '16px 30px', '& > div': { maxWidth: 680, margin: '0 auto' } })
const Track = styled('div')({
  flex: 1,
  minHeight: 0,
  display: 'flex',
  position: 'relative',
  '[data-phone-study] &': { touchAction: 'pan-y pinch-zoom' },
  // Android WebView 按手指遇到的第一个滚动容器判断手势，只给外层设会在横滑时收到 pointercancel。
  '[data-phone-study] & > div': { minWidth: 0, touchAction: 'pan-y pinch-zoom', padding: '0 clamp(19px,6.4vw,30px) 24px' },
  '& > [data-neighbor]': { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' },
})
const Head = styled('div')({
  padding: '17px 0 18px',
  overflowWrap: 'anywhere',
  '& > .reading': { margin: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') },
  '& > .word': { display: 'flex', alignItems: 'center', gap: 12, '& > h2': { minWidth: 0, margin: 0, fontSize: typeSize.headingMedium, lineHeight: 1.35, fontWeight: 600, color: `var(--word, ${role('on-surface')})`, hyphens: 'auto', '&[data-long]': { fontSize: typeSize.titleLarge } } },
  '& > .word button': { flex: 'none', width: 42, height: 42, background: `color-mix(in srgb, var(--word, ${role('primary')}) 10%, transparent)`, '--icon-fg': `var(--word, ${role('primary')})`, '&::after': { inset: '-2px' } },
  '& > .meaning': { margin: '8px 0 0', fontSize: typeSize.body, lineHeight: '26px', textWrap: 'pretty', '& > :not(:last-child)': { marginRight: 9, verticalAlign: 1 }, '&[data-state=none]': { color: role('on-surface-variant') } },
  '& > .usage': { margin: '5px 0 0', fontSize: typeSize.captionSmall, lineHeight: 1.7, whiteSpace: 'pre-line', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& > .word > h2[data-kind=grammar]': { color: role('primary') },
  '[data-phone-study] &': {
    textAlign: 'left',
    padding: '10px 0 14px',
    '& > .reading': { fontSize: typeSize.body, letterSpacing: '.11em', color: role('primary'), lineHeight: 1.55 },
    '& > .word': {
      minHeight: 56,
      margin: '4px 0 0',
      gap: 8,
      '& > h2': {
        // 两个按钮靠在右边一起，不散开
        marginRight: 'auto',
        fontSize: 'clamp(38px,12.3vw,48px)',
        color: `color-mix(in srgb,${role('on-surface')} 84%,${role('primary')})`,
        lineHeight: 1.2,
        letterSpacing: '.035em',
        textWrap: 'balance',
        '&:lang(en)': { fontSize: 'clamp(28px,9.5vw,40px)', letterSpacing: 0 },
        '&[data-long]': { fontSize: typeSize.headingSmall, letterSpacing: 0 },
      },
      '& button': { width: 44, height: 44, background: `color-mix(in srgb,${role('paper')} 85%,transparent)`, '--icon-fg': role('primary'), '&::after': { inset: 0 } },
    },
    '& > .word > h2[data-kind=grammar]': { fontSize: 'clamp(29px,9vw,40px)', letterSpacing: 0, lineHeight: 1.35 },
    '& > .meaning': { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '5px 11px', fontSize: typeSize.titleSmall, fontWeight: 600, marginTop: 10, lineHeight: 1.48, '& > :not(:last-child)': { marginRight: 0 }, '& > :last-child': { order: -1 } },
    '& > .usage': { fontSize: typeSize.caption, marginTop: 5, textWrap: 'pretty' },
    '& > .inflection': { fontSize: typeSize.bodySmall, color: role('on-surface-variant'), marginTop: 7, '& mark': { background: role('primary-container'), color: role('on-primary-container') } },
  },
})

export function Heading({ v, phoneStudy = false, query = false }: { v: FavoriteView; phoneStudy?: boolean; query?: boolean }) {
  const { t } = useTranslation(['favorites', 'common'])
  const lang = language(v.lang)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  const facts = useWordFacts(v.lang, word)
  if (v.kind === 'sentence') return phoneStudy ? null : <Head sx={{ py: '9px' }} />
  const isWord = v.kind === 'word'
  const line = phoneStudy && isWord ? markedLine(v) : []
  const form = line.find((part) => part.mark)?.text
  const reading = isWord ? v.reading || facts.reading || '' : ''
  return (
    <Head>
      {reading && reading !== v.text && (
        <BookText as="p" className="reading" lang={lang}>
          {reading}
        </BookText>
      )}
      <div className="word">
        <BookText as="h2" lang={lang} data-testid={query ? ids.lookup.query : ids.favorites.detailText} data-kind={v.kind} data-long={lang.width(v.text) > 9 || (query && !lang.space && Array.from(v.text).length >= 6) ? '' : undefined}>
          <InlineText place={v.place} text={v.text} />
        </BookText>
        {isWord && !query && <ReviewFlag v={v} detail />}
        {isWord && <SpeakWord testId={query ? ids.lookup.speak : ids.favorites.detailSpeak} lang={v.lang} word={word} iconSize={phoneStudy ? 23 : 20} />}
        {query && !isWord && <SpeakButton testId={ids.lookup.speak} clip={{ text: v.text, lang: v.lang }} iconSize={23} />}
      </div>
      {form && form !== v.text && (
        <BookText as="p" lang={lang} className="inflection">
          <Marked parts={[{ text: form, mark: true }]} />
        </BookText>
      )}
      <p className="meaning" data-testid={ids.favorites.detailMeaning} data-state={v.meaning ? undefined : 'none'}>
        {isWord ? <WordTags lang={v.lang} native={v.record.explainLang} word={word} /> : <Term id="grammar">{t('common:kind.grammar')}</Term>}
        <span data-testid={query ? ids.lookup.meaning : undefined}>{v.meaning || t('noMeaning')}</span>
      </p>
      {v.detail && v.detail !== v.meaning && <p className="usage">{v.detail}</p>}
    </Head>
  )
}

export interface DetailProps {
  v: FavoriteView
  phone: boolean
  list: FavoriteView[]
  /** 在现在这个列表里是第几条，已经不在里面的是 -1 */
  at: number
  total: number
  /** 占满整个画面 */
  full: boolean
  onClose(): void
  onStep(by: 1 | -1): void
}
const Origins = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  paddingBlock: 10,
  '& button': { minHeight: 44, padding: '6px 12px', borderRadius: corner.pill, background: role('surface-container'), maxWidth: '100%', ...ellipsis, fontSize: typeSize.caption },
  '& button[aria-pressed=true]': { background: role('primary-container'), color: role('on-primary-container') },
})
export function Detail({ v: initial, phone, list, at, total, full, onClose, onStep }: DetailProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const [selected, select] = useState<{ id: string; key: string }>()
  const items = variants(initial)
  const v = selected?.id === initial.id ? (items.find((item) => sourceKey(item.record) === selected.key) ?? initial) : initial
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const result = useMemo(() => (v.kind === 'sentence' ? resolveResult({ library, records }, { type: 'favorite', id: v.id, key: sourceKey(v.record) }, v.record) : null), [library, records, v.kind, v.id, v.record])
  const more = useMenu()
  const formMenu = useMenu()
  const actions = useRowActions()
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(false)
  // 那一章还没有读进来的，读进来，出处和高亮才是书里现在的样子
  const book = useData((s) => unread(s, { type: 'favorite', id: v.id, key: sourceKey(v.record) })?.bookId)
  const chapter = useData((s) => unread(s, { type: 'favorite', id: v.id, key: sourceKey(v.record) })?.chapter)
  useEffect(() => {
    // 读不到就用收藏时存着的那一句，照样能看
    if (book && chapter) void background(loadChapters(book, [chapter]), { area: 'storage', level: 'warning', code: 'storage.read', recovering: true })
  }, [book, chapter])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换一条就从头看起
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    setPinned(false)
  }, [v.id])
  // 占满画面的，读屏软件和键盘从这里接着走；在旁边的，焦点留在列表里
  useEffect(() => {
    if (full && !root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true })
  }, [full])
  // 走到头，按钮不能再按了，焦点不能丢
  const step = (by: 1 | -1) => {
    onStep(by)
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) root.current?.focus({ preventScroll: true })
    })
  }
  const studyingWord = v.kind === 'word'
  const encounters = useWordPlaces(v, studyingWord)
  const shown = studyingWord ? encounters.shown : v
  const pages = useMemo(() => list.slice(Math.max(0, at - 1), at + 2).map((item) => item.id), [list, at])
  const pager = usePager({
    enabled: phone && at >= 0,
    kind: v.id,
    pages,
    container: root,
    onCommit: (id) => {
      if (list[at + 1]?.id === id) step(1)
      else if (list[at - 1]?.id === id) step(-1)
    },
  })
  const { offsetPx, neighbor, neighborSide, durationMs } = pager.state
  const adjacent = neighbor ? list[at + neighborSide] : null
  const move = (by: 1 | -1) => {
    const id = list[at + by]?.id
    if (phone && id) pager.goToKind(id)
    else step(by)
  }
  const { edit, copy, remove } = actions(v)
  // 占满画面时，这就是这一页的标题
  const Name = full ? 'h1' : 'h2'
  return (
    <Root data-phone-study={phone ? '' : undefined} ref={root} tabIndex={-1} data-testid={ids.favorites.detail} data-id={v.text} data-full={full ? '' : undefined} aria-label={t(`detailTitle.${v.kind}`)}>
      <Bar>
        {full && <IconButton testId={ids.favorites.detailBack} icon="back" label={t('detailBack')} onClick={onClose} />}
        <Name className="name">{t(`detailTitle.${v.kind}`)}</Name>
        {!phone && at >= 0 && <small data-testid={ids.favorites.detailCount}>{`${at + 1} / ${total}`}</small>}
        <i />
        <IconButton testId={ids.favorites.detailPrevious} icon={phone ? 'chevronLeft' : 'chevronUp'} label={t('previous')} disabled={at <= 0} onClick={() => move(-1)} />
        {phone && pinned && (
          <Pressable className="pinned" data-testid={ids.favorites.detailTop} aria-label={t('study.top', { text: v.text })} onClick={() => body.current?.scrollTo({ top: 0 })}>
            <BookText as="span" lang={v.lang}>
              <InlineText place={v.place} text={v.text} />
            </BookText>
          </Pressable>
        )}
        {phone && at >= 0 && (
          <small data-testid={ids.favorites.detailCount} aria-live="polite">
            <b>{at + 1}</b>
            {` / ${total}`}
          </small>
        )}
        <IconButton testId={ids.favorites.detailNext} icon={phone ? 'chevronRight' : 'chevronDown'} label={t('next')} disabled={at < 0 || at >= total - 1} onClick={() => move(1)} />
        {phone && <i />}
        <IconButton testId={ids.favorites.detailMore} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={more.open} />
        {!full && <IconButton testId={ids.favorites.detailClose} icon="close" label={t('detailClose')} onClick={onClose} />}
      </Bar>
      <Track {...(phone ? pager.handlers : {})} style={phone && (offsetPx || durationMs) ? { transform: `translate3d(${offsetPx}px,0,0)`, transition: durationMs ? `transform ${durationMs}ms cubic-bezier(.22,1,.36,1)` : 'none' } : undefined}>
        <Body ref={body} data-word-scroll={phone ? '' : undefined} onScroll={phone ? (e) => setPinned(e.currentTarget.scrollTop > 109) : undefined}>
          <Colored data-class={shown.kind === 'word' ? wordClass(shown.record) : undefined}>
            {items.length > 1 && (
              <Origins>
                {items.map((item, i) => {
                  const key = sourceKey(item.record)
                  const source = item.record.source
                  return (
                    <Pressable key={key} data-testid={ids.favorites.origin} data-id={i} aria-pressed={item === v} onClick={() => select({ id: v.id, key })}>
                      {i + 1} · {item.bookTitle || (source.from === 'lookup' ? (source.image ? t('common:kind.image') : t('fromLookup')) : t('fromOwn'))} · {item.record.explainLang}
                    </Pressable>
                  )
                })}
              </Origins>
            )}
            {result ? (
              <>
                <StudyPanel key={v.id + sourceKey(v.record)} r={result} favorite notes={<Noting v={v} phoneStudy={phone} />} />
                <Group key={v.id + sourceKey(v.record) + '-ask'} topic="ask" title={t('study.ask')}>
                  <FollowUps inline r={result} />
                </Group>
              </>
            ) : (
              <>
                {v.record.result?.origin?.image && <SourceImage image={v.record.result.origin.image} />}
                <Heading v={shown} phoneStudy={phone || studyingWord} />
                <Excerpt key={'excerpt' + v.id + sourceKey(v.record)} v={shown} phoneStudy={phone || studyingWord} {...(studyingWord && { onForm: formMenu.open })} />
                <Noting key={'note' + v.id} v={v} phoneStudy={phone} places={studyingWord ? <WordPlaces v={v} view={encounters} /> : null} />
                {studyingWord ? <WordStudy key={'study' + v.id + sourceKey(v.record)} v={v} shown={shown} formMenu={formMenu} /> : <Extras v={v} />}
              </>
            )}
            {v.record.sample && <Sample data-hidden={phone ? '' : undefined}>{t('sample')}</Sample>}
          </Colored>
        </Body>
        {phone && adjacent && (
          <Body inert aria-hidden="true" data-neighbor="" style={{ transform: `translate3d(${neighborSide * 100}%,0,0)` }}>
            <Colored data-class={adjacent.kind === 'word' ? wordClass(adjacent.record) : undefined}>
              <Heading v={adjacent} phoneStudy />
              <Excerpt v={adjacent} phoneStudy />
              <Noting v={adjacent} phoneStudy />
            </Colored>
          </Body>
        )}
      </Track>
      <ActionMenu control={more} label={t('common:action.more')} groups={[[edit, copy], [remove]]} />
    </Root>
  )
}
const Colored = styled('div')(wordColors())
const Sample = styled('p')({ '&[data-hidden]': visuallyHidden, margin: '14px 0 0', fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') })
