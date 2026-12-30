import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { wordClass } from '@yuibook/shared'
import { type MouseEvent, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteDisplay, type FavoriteView, favoriteMatch, markText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, pickedBar, role, stateFade } from '../../theme/index.ts'
import { BookText, Button, holdable, Icon, Marked, type Point, useLongPress } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
import { clipFor } from './actions.ts'
import { phoneWordLook, rowLook } from './look.ts'
import { summaryLine } from './markedLine.ts'
import { Answer, ReviewFlag, useCurtain, useRevealed } from './Review.tsx'
import { useFavorites } from './store.ts'

/** 一条。都在同一张纸上，条和条之间只有一道细线，不各画各的卡片 */
const Cell = styled('li')({
  ...holdable,
  '& .row-actions': { display: 'contents' },
  '& [data-flags] .row-actions': {
    display: 'flex',
    gridArea: 'open',
    alignSelf: 'center',
    justifySelf: 'end',
    alignItems: 'center',
    '& button': { height: 44, margin: 0, transform: 'none', '&::after': { inset: 0 } },
  },

  container: 'favorite / inline-size',
  position: 'relative',
  isolation: 'isolate',
  display: 'grid',
  // 左右各多出一点，选中的底色比字宽，又不会被裁掉
  margin: '0 -8px',
  padding: '0 8px',
  '&::after': { content: '""', position: 'absolute', inset: '0 8px auto', height: 1, background: 'var(--rule, transparent)' },
  '&::before': { content: '""', position: 'absolute', zIndex: -1, inset: '3px 0', borderRadius: corner.row },
  '&[data-lazy]': { contentVisibility: 'auto', containIntrinsicSize: 'auto var(--tall,77px)' },
  '&[data-on]::before': pickedBar(`color-mix(in srgb, ${role('primary-container')} 46%, ${role('paper')})`),
  '@media (hover: hover)': { '&:not([data-on]):hover::before': { background: `color-mix(in srgb, ${role('surface')} 69%, transparent)` } },
})
const Body = styled('div')(rowLook)
const MobileWord = styled('div')(phoneWordLook)
/** 选多条时，「详情」的位置上是一个勾 */
const Ghost = styled('span')({ visibility: 'hidden', display: 'inline-flex', alignItems: 'center', fontWeight: 500, whiteSpace: 'nowrap', '&::after': { content: 'none' }, '& > svg': { width: 16, height: 16, margin: '0 -3px 0 1px' } })
const Check = styled('i')({
  gridArea: 'open',
  justifySelf: 'end',
  display: 'grid',
  placeItems: 'center',
  width: 24,
  height: 24,
  margin: 8,
  marginRight: 0,
  borderRadius: corner.small,
  boxShadow: `inset 0 0 0 2px ${role('outline')}`,
  transition: `background-color .15s, ${stateFade}`,
  '& > svg': { strokeWidth: 3, opacity: 0 },
  '[aria-pressed=true] > &': { background: role('primary'), color: role('on-primary'), boxShadow: 'none', '& > svg': { opacity: 1 } },
})

/** 找到的几个字标出来 */
function Found({ text, query }: { text: string; query: string }) {
  return query ? <Marked parts={markText(text, query)} /> : text
}
interface Shown {
  display: FavoriteDisplay
  v: FavoriteView
  query: string
  /** 正在选多条：整条是一个按钮，里面不再放按钮，它们的位置照样空着，字就不会动 */
  picking: boolean
}
function Flag({ v }: { v: FavoriteView }) {
  const { t } = useTranslation('favorites')
  return v.notesDiffer && <b className="flag">{t('note.twoShort')}</b>
}
/** 单词：读音在上，词用词性的颜色，后面是词性、重音和意思 */
function WordRow({ v, query, picking, quote, source, display }: Shown & { quote: boolean; source: boolean }) {
  const { t } = useTranslation('favorites')
  const lang = language(v.lang)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  // 收藏时不知道读音的，用词表里的，和阅读时的卡片一样
  const facts = useWordFacts(v.lang, word)
  const revealed = useRevealed(v.id)
  const meaning = display.meaning || revealed
  const said = v.reading || facts.reading || ''
  return (
    <>
      <span className="main">
        <span className="lemma">
          {display.reading && said && said !== v.text && (
            <BookText className="reading" lang={lang}>
              <Found text={said} query={query} />
            </BookText>
          )}
          <BookText as="b" className="word" lang={lang}>
            <Found text={v.text} query={query} />
          </BookText>
        </span>
        {(meaning || display.tags) && (
          <span className="meaning">
            {display.tags && <WordTags lang={v.lang} native={v.record.explainLang} word={word} />}
            {meaning && (
              <Answer className="gloss" v={v}>
                <Flag v={v} />
                {v.meaning ? <Found text={v.meaning} query={query} /> : <span className="missing">{t('noMeaning')}</span>}
              </Answer>
            )}
          </span>
        )}
      </span>
      {((source && v.bookTitle) || (quote && v.sentence)) && (
        <span className="origin">
          {quote && v.sentence && (
            <BookText className="context" lang={v.lang}>
              <InlineText place={v.place} parts={summaryLine(v)} />
            </BookText>
          )}
          {source && v.bookTitle && (
            <BookText className="badge" lang={v.book?.lang ?? v.lang}>
              {v.bookTitle}
            </BookText>
          )}
        </span>
      )}
      {!picking && (
        <span className="sound">
          <SpeakWord testId={ids.favorites.itemSpeak} lang={v.lang} word={word} iconSize={20} />
        </span>
      )}
    </>
  )
}
/** 句子和语法：原文，下面是译文或意思。mixed 是和单词排在一起，写明是哪一种 */
function PieceRow({ v, query, picking, mixed, display }: Shown & { mixed: boolean }) {
  const { t } = useTranslation('favorites')
  return (
    <>
      <span className="main">
        <BookText className="text" lang={v.lang}>
          {mixed && <i>{t(v.kind === 'grammar' ? 'edit.grammar' : 'edit.sentence')}</i>}
          <InlineText place={v.place} parts={markText(v.text, query)} />
        </BookText>
        {display.meaning && (
          <Answer className="translation" v={v}>
            <Flag v={v} />
            {v.meaning ? <InlineText place={v.place} translated parts={markText(v.meaning, query)} /> : t(v.kind === 'sentence' ? 'noTranslation' : 'noMeaning')}
          </Answer>
        )}
      </span>
      {!picking && v.kind === 'sentence' && (
        <span className="sound">
          <SpeakButton testId={ids.favorites.itemPlay} clip={clipFor(v)} sentence iconSize={20} />
        </span>
      )}
    </>
  )
}

export interface RowProps {
  phone: boolean
  display: FavoriteDisplay
  v: FavoriteView
  lazy: boolean
  /** 几种排在一起看 */
  mixed: boolean
  quote: boolean
  source: boolean
  /** 旁边正在看它 */
  current: boolean
  /** 正在选多条时，这一条选中了没有 */
  picked: boolean | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
}
/** 一条收藏。平时只有「详情」会打开详情，点别处什么都不发生 */
export const Row = memo(function Row({ v, phone, display, lazy, mixed, quote, source, current, picked, onOpen, onMenu }: RowProps) {
  const { t } = useTranslation('favorites')
  const query = useFavorites((s) => s.filter.query.trim())
  const hold = useLongPress()
  const picking = picked !== null
  const shown = { v, query, picking, display }
  const curtain = useCurtain()
  // 是否给按钮留位只由整列的显示模式决定，标记单个词不能改变排版。
  const showFlag = !picking && v.kind === 'word' && display.flags !== 'never' && (display.flags === 'always' || curtain)
  const Content = phone && v.kind === 'word' ? MobileWord : Body
  return (
    <Cell data-card={v.id} data-lazy={lazy || undefined} data-on={current || picked || undefined} {...(!picking && hold((place) => onMenu(v, place)))}>
      <Content
        data-flags={showFlag ? '' : undefined}
        as={picking ? 'button' : 'div'}
        data-testid={ids.favorites.item}
        data-id={v.text}
        data-key={picking ? v.id : undefined}
        data-kind={v.kind}
        data-origin={quote ? 'quote' : source ? 'source' : undefined}
        data-match={favoriteMatch(v, query) ?? undefined}
        data-class={v.kind === 'word' ? wordClass(v.record) : undefined}
        aria-pressed={picked ?? undefined}
        aria-current={current || undefined}
        onClick={picking ? (e) => onOpen(v, e) : undefined}
      >
        {v.kind === 'word' ? <WordRow {...shown} quote={quote} source={source} /> : <PieceRow {...shown} mixed={mixed} />}
        {picking ? (
          <>
            <Ghost className="open" aria-hidden>
              <Icon name="chevronRight" />
            </Ghost>
            <Check className="check">
              <Icon name="check" size={16} />
            </Check>
          </>
        ) : (
          <span className="row-actions">
            <Button className="open" testId={ids.favorites.details} data-id={v.text} data-key={v.id} aria-label={t('openDetail', { word: v.text })} aria-expanded={current} onClick={(e) => onOpen(v, e)}>
              <Icon name="chevronRight" />
            </Button>
            {showFlag && <ReviewFlag v={v} />}
          </span>
        )}
      </Content>
    </Cell>
  )
})
