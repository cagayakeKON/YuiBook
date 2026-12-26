import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { wordClass } from '@yuibook/shared'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, loadChapters, unread, useData } from '../../data/index.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, role, SAFE_TOP, typeSize, wordColors } from '../../theme/index.ts'
import { ActionMenu, BookText, IconButton, Term, useMenu } from '../../ui/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
import { PANE } from './columns.ts'
import { Excerpt } from './Excerpt.tsx'
import { Extras } from './Extras.tsx'
import { RULE } from './look.ts'
import { Noting } from './Noting.tsx'
import { useRowActions } from './useRowActions.ts'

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
const Head = styled('div')({
  padding: '17px 0 18px',
  overflowWrap: 'anywhere',
  '& > .reading': { margin: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') },
  '& > .word': { display: 'flex', alignItems: 'center', gap: 12, '& > h2': { minWidth: 0, margin: 0, fontSize: typeSize.headingMedium, lineHeight: 1.35, fontWeight: 600, color: `var(--word, ${role('on-surface')})`, hyphens: 'auto', '&[data-long]': { fontSize: typeSize.titleLarge } } },
  '& > .word button': { flex: 'none', width: 42, height: 42, background: `color-mix(in srgb, var(--word, ${role('primary')}) 10%, transparent)`, '--icon-fg': `var(--word, ${role('primary')})`, '&::after': { inset: '-2px' } },
  '& > .meaning': { margin: '8px 0 0', fontSize: typeSize.body, lineHeight: '26px', textWrap: 'pretty', '& > :not(:last-child)': { marginRight: 9, verticalAlign: 1 }, '&[data-state=none]': { color: role('on-surface-variant') } },
  '& > .usage': { margin: '5px 0 0', fontSize: typeSize.captionSmall, lineHeight: 1.7, whiteSpace: 'pre-line', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& > .word > h2[data-kind=grammar]': { color: role('primary') },
})

function Heading({ v }: { v: FavoriteView }) {
  const { t } = useTranslation(['favorites', 'common'])
  const lang = language(v.lang)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  const facts = useWordFacts(v.lang, word)
  if (v.kind === 'sentence') return <Head sx={{ py: '9px' }} />
  const isWord = v.kind === 'word'
  const reading = isWord ? v.reading || facts.reading || '' : ''
  return (
    <Head>
      {reading && reading !== v.text && (
        <BookText as="p" className="reading" lang={lang}>
          {reading}
        </BookText>
      )}
      <div className="word">
        <BookText as="h2" lang={lang} data-testid={ids.favorites.detailText} data-kind={v.kind} data-long={lang.width(v.text) > 9 ? '' : undefined}>
          {v.text}
        </BookText>
        {isWord && <SpeakWord testId={ids.favorites.detailSpeak} lang={v.lang} word={word} unusual={v.unusual} iconSize={20} />}
      </div>
      <p className="meaning" data-testid={ids.favorites.detailMeaning} data-state={v.meaning ? undefined : 'none'}>
        {isWord ? <WordTags lang={v.lang} native={v.record.explainLang} word={word} /> : <Term id="grammar">{t('common:kind.grammar')}</Term>}
        <span>{v.meaning || t('noMeaning')}</span>
      </p>
      {v.detail && v.detail !== v.meaning && <p className="usage">{v.detail}</p>}
    </Head>
  )
}

export interface DetailProps {
  v: FavoriteView
  /** 在现在这个列表里是第几条，已经不在里面的是 -1 */
  at: number
  total: number
  /** 占满整个画面 */
  full: boolean
  onClose(): void
  onStep(by: 1 | -1): void
}
export function Detail({ v, at, total, full, onClose, onStep }: DetailProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const more = useMenu()
  const actions = useRowActions()
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // 那一章还没有读进来的，读进来，出处和高亮才是书里现在的样子
  const book = useData((s) => unread(s, { type: 'favorite', id: v.id })?.bookId)
  const chapter = useData((s) => unread(s, { type: 'favorite', id: v.id })?.chapter)
  useEffect(() => {
    // 读不到就用收藏时存着的那一句，照样能看
    if (book && chapter) void background(loadChapters(book, [chapter]), { area: 'storage', level: 'warning', code: 'storage.read', recovering: true })
  }, [book, chapter])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换一条就从头看起
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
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
  const { edit, copy, remove } = actions(v)
  // 占满画面时，这就是这一页的标题
  const Name = full ? 'h1' : 'h2'
  return (
    <Root ref={root} tabIndex={-1} data-testid={ids.favorites.detail} data-id={v.text} data-full={full ? '' : undefined} aria-label={t(`detailTitle.${v.kind}`)}>
      <Bar>
        {full && <IconButton testId={ids.favorites.detailBack} icon="back" label={t('detailBack')} onClick={onClose} />}
        <Name className="name">{t(`detailTitle.${v.kind}`)}</Name>
        {at >= 0 && <small data-testid={ids.favorites.detailCount}>{`${at + 1} / ${total}`}</small>}
        <i />
        <IconButton testId={ids.favorites.detailPrevious} icon="chevronUp" label={t('previous')} disabled={at <= 0} onClick={() => step(-1)} />
        <IconButton testId={ids.favorites.detailNext} icon="chevronDown" label={t('next')} disabled={at < 0 || at >= total - 1} onClick={() => step(1)} />
        <IconButton testId={ids.favorites.detailMore} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={more.open} />
        {!full && <IconButton testId={ids.favorites.detailClose} icon="close" label={t('detailClose')} onClick={onClose} />}
      </Bar>
      <Body ref={body}>
        <Colored data-class={v.kind === 'word' ? wordClass(v.record) : undefined}>
          <Heading v={v} />
          <Excerpt v={v} />
          <Noting key={v.id} v={v} />
          <Extras v={v} />
          {v.record.sample && <Sample>{t('sample')}</Sample>}
        </Colored>
      </Body>
      <ActionMenu control={more} label={t('common:action.more')} groups={[[edit, copy], [remove]]} />
    </Root>
  )
}
const Colored = styled('div')(wordColors())
const Sample = styled('p')({ margin: '14px 0 0', fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') })
