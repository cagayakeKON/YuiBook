import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { language } from '@yuibook/languages'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { brief, faceOf, favoritePlace, forgetLookup, grammarIn, hasLetters, lookupId, markText, nativeOf, type PartView, type ResultView, relatedRef, run, setNote, spotsOf, stripLengths, type Talk, talkKey, useData } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog } from '../../dialogs.tsx'
import { type Answering, answering, askMore, dropTalk, forgetAnswer, keepTalk, talkIn } from '../../engine/explain/index.ts'
import { background } from '../../errors.ts'
import { termsOf } from '../../i18n/terms.ts'
import { paths, useGo } from '../../navigation.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, radius, role, typeSize, visuallyHidden, wordColors } from '../../theme/index.ts'
import { ActionMenu, Bone, BookText, Button, Dialog, Icon, IconButton, Marked, Pressable, Ruby, Seal, SkeletonLines, Strip, Term, TermRow, TextInput, toast, useMenu, withUndo } from '../../ui/index.ts'
import { Asking, TroubleButtons, troubleOf, useSlow } from '../explain/index.ts'
import { Incomplete, useFarPlaces } from '../finding/index.ts'
import { clipOf, playClip, SpeakButton } from '../player/index.ts'
import { NoteAndTags, SaveButton, useIsSaved, useToggleSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordSpot, WordTags } from '../word/index.ts'
import { OwnPicture } from './Cards.tsx'
import { PartDetail } from './PartGlosses.tsx'
import { lookup, useLookup } from './store.ts'
import { useOpenResult } from './useOpenResult.ts'
import { usePicture } from './usePicture.ts'
import { useAnswerRows, useRedoResult, type Whole } from './useWhole.ts'
import { OtherLanguages } from './Waiting.tsx'

const wordsHere = (r: ResultView): Word[] => (r.here && r.place ? (r.place.book.sentences[r.place.index]?.words.filter((w) => w.lemma === r.query && (!r.reading || !w.lemmaReading || w.lemmaReading === r.reading)) ?? []) : [])

const Sheet = styled('div')({
  '@media (max-width:599.95px)': { background: 'transparent', borderRadius: 0, overflow: 'visible' },
  background: role('paper'),
  borderRadius: corner.surface,
  overflow: 'hidden',
})
const SecHead = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  minHeight: 38,
  margin: '18px 2px 6px',
  '& > h2': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 600, color: role('on-surface') },
  '& > small': { fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') },
})
const CardPad = styled('div')({
  '@media (max-width:599.95px)': { '&&': { padding: '10px 0 15px' } },
  padding: '18px 18px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '20px 24px 22px' },
})
const TopRow = styled('div')({
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 8,
  '& > .head': { flex: 1, minWidth: 0 },
})
const HeadActions = styled('div')({
  '@media (max-width:599.95px)': { margin: 0, '& .more svg': { transform: 'rotate(90deg)' }, '&[data-voice]': { borderRadius: '50%', background: role('paper'), alignSelf: 'center', marginLeft: 8, boxShadow: `0 2px 10px color-mix(in srgb,${role('primary')} 8%,transparent)` } },
  display: 'flex',
  alignItems: 'center',
  flex: 'none',
  margin: '-6px -10px 0 0',
  color: role('primary'),
  '& button': { color: 'inherit' },
  '& .more': { color: role('on-surface-variant') },
})
const ReadingLine = styled('div')({
  '@media (max-width:599.95px)': { color: role('primary'), fontSize: typeSize.body, marginBottom: 7 },
  display: 'block',
  fontSize: typeSize.caption,
  lineHeight: '20px',
  letterSpacing: '.04em',
  color: role('on-surface-variant'),
  marginBottom: 4,
})
const HeadWord = styled('h1')({
  '@media (max-width:599.95px)': { fontSize: 'clamp(36px,10.6vw,45px)', '&[data-long]': { fontSize: typeSize.pageTitle } },
  display: 'block',
  fontSize: 'clamp(28px, 6.4cqi, 38px)',
  lineHeight: 1.32,
  fontWeight: 600,
  overflowWrap: 'anywhere',
  '&[data-long]': { fontSize: 'clamp(22px, 4.8cqi, 30px)', lineHeight: 1.45 },
})
const SentenceTitle = styled('h1')({
  '@media (max-width:599.95px)': { fontSize: 'clamp(21px,6.2vw,25px)', lineHeight: 1.7, letterSpacing: '.015em', fontWeight: 550, textWrap: 'pretty' },
  display: 'block',
  fontSize: 'clamp(20px, 4.5cqi, 26px)',
  lineHeight: 1.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
})
const Keyline = styled('div')({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px 10px',
  marginTop: 10,
})
const TagWrap = styled('span')({
  display: 'inline-flex',
  ...wordColors(),
})
const CoreMeaning = styled('p')({
  fontSize: typeSize.subtitleLarge,
  lineHeight: '28px',
  fontWeight: 600,
  color: role('on-surface'),
  textWrap: 'pretty',
  margin: 0,
})
const HereCaption = styled('small')({
  display: 'block',
  fontSize: typeSize.captionSmall,
  lineHeight: '18px',
  fontWeight: 500,
  color: role('on-surface-variant'),
  marginBottom: 2,
})
const BriefNote = styled('div')({
  marginTop: 10,
  display: 'grid',
  gap: 6,
  '& > p': {
    fontSize: typeSize.bodySmall,
    lineHeight: '24px',
    color: role('on-surface-variant'),
    textWrap: 'pretty',
  },
})
const Spots = styled('div')({ marginTop: 10, display: 'grid', gap: 6 })

/** 嵌入顶部结果卡底部的原书例句，突出显示来源与回书入口 */
const MatchedSource = styled('div')({
  '@media (max-width:599.95px)': { padding: '14px 7px', background: 'transparent' },
  borderTop: `1px solid ${role('outline-variant')}`,
  padding: '10px 18px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '12px 24px 20px' },
  '& > .bar': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
    '& > button:last-of-type': { marginRight: -10, color: role('primary') },
  },
  '& .quote': {
    display: 'block',
    fontSize: typeSize.subtitle,
    lineHeight: 1.75,
    fontWeight: 500,
    color: role('on-surface'),
    overflowWrap: 'anywhere',
    '& mark': { background: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.joint, padding: '0 2px' },
  },
  '& .tr': {
    marginTop: 6,
    fontSize: typeSize.caption,
    lineHeight: '22px',
    color: role('on-surface-variant'),
    textWrap: 'pretty',
  },
  '& .sense-here': {
    fontSize: typeSize.caption,
    fontWeight: 600,
    color: role('primary'),
    marginBottom: 4,
  },
})
const SourceButton = styled(Button)({
  height: 44,
  minHeight: 44,
  maxWidth: '100%',
  fontSize: typeSize.caption,
  fontWeight: 500,
  '& > span': ellipsis,
})

/** 右上角动作：朗读、收藏、更多 */
export function TopActions({ r, writing = false, hideSpeak = false, inBar = false }: { r: ResultView; writing?: boolean; hideSpeak?: boolean; inBar?: boolean }) {
  const voiceOnly = useMediaQuery((theme) => theme.breakpoints.down('sm')) && !writing && !inBar
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const go = useGo()
  const menu = useMenu()
  const saved = useIsSaved(r.draft.id)
  const redo = useRedoResult(r)
  const toggle = useToggleSaved()
  const history = lookupId(r.lang, r.query)
  const remembered = useData((s) => s.records.lookups.has(history))
  const savedRecord = useData((s) => (r.ref.type === 'favorite' ? s.records.favorites.get(r.ref.id) : undefined))
  const library = useData((s) => s.library)
  const place = r.place ?? (savedRecord && favoritePlace(library, savedRecord))
  const sentence = place?.book.sentences[place.index]
  const toBook = () => place && sentence && go(paths.read(place.book.id), { state: { sentenceId: sentence.id } })
  const copy = async () => {
    const head = r.reading ? t('copyWithReading', { text: r.query, reading: r.reading }) : r.query
    toast((await copyText([head, r.meaning, r.note].filter(Boolean).join('\n'))) ? t('common:message.copied') : t('common:message.copyFailed'))
  }
  const voice = (
    <>
      {!hideSpeak &&
        (r.kind === 'word' ? (
          <SpeakWord testId={ids.lookup.speak} lang={r.lang} word={{ lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }} unusual={r.unusual} />
        ) : (
          <SpeakButton testId={ids.lookup.speak} clip={place && r.kind === 'sentence' ? clipOf(place.book, place.index) : { text: r.query, lang: r.lang, reading: r.reading }} />
        ))}
    </>
  )
  if (voiceOnly) return hideSpeak ? null : <HeadActions data-voice="">{voice}</HeadActions>
  return (
    <HeadActions>
      {voice}
      <IconButton testId={ids.lookup.save} icon="bookmark" size="medium" disabled={writing} pressed={saved} label={saved ? t('common:action.saved') : t('common:action.favorite')} onClick={() => toggle(r.draft)} />
      <IconButton className="more" testId={ids.lookup.more} icon="more" size="medium" disabled={writing} label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
      <ActionMenu
        control={menu}
        label={t('common:action.more')}
        groups={[
          [
            place && sentence && { testId: ids.lookup.menuToBook, icon: 'book', label: t('action.toBook'), onSelect: () => void toBook() },
            r.place && place && sentence && r.kind === 'sentence'
              ? { testId: ids.lookup.menuEdit, icon: 'edit', label: t('action.editSentence'), onSelect: () => editSentenceDialog.open({ bookId: place.book.id, sentenceId: sentence.id }) }
              : {
                  testId: ids.lookup.menuEdit,
                  icon: 'edit',
                  label: saved ? t('action.edit') : t('action.change'),
                  onSelect: () => editFavoriteDialog.open({ draft: r.draft, onSaved: (id) => lookup.replace({ type: 'favorite', id }) }),
                },
            { testId: ids.lookup.menuCopy, icon: 'copy', label: t('action.copy'), onSelect: () => void copy() },
            redo && { testId: ids.lookup.menuRedo, icon: 'spark', label: t('explain:redo'), onSelect: redo },
          ],
          [
            remembered && {
              testId: ids.lookup.menuForget,
              icon: 'delete',
              label: t('action.forget'),
              danger: true,
              onSelect: () => toast(t('action.forgotten'), { label: t('common:action.undo'), run: run(forgetLookup({ id: history })) }),
            },
          ],
        ]}
      />
    </HeadActions>
  )
}

function WordAnswerCard({ whole, writing }: { whole: Whole; writing: boolean }) {
  const { r, meaning } = whole
  const { t } = useTranslation(['lookup', 'common'])
  const go = useGo()
  const lang = language(r.lang)
  const known = r.kind === 'word' && (r.pos !== 'X' || !!r.type)
  const native = nativeOf(r)
  const s = r.place?.book.sentences[r.place.index]
  const spots = r.kind === 'word' && s ? spotsOf(s, wordsHere(r)) : []
  const facts = useWordFacts(r.lang, { lemma: r.query, reading: r.reading, pos: r.pos, type: r.type })
  const reading = r.reading || (known && facts.reading) || ''
  const firstOcc = r.occurrences[0]
  const firstSentence = firstOcc?.place.book.sentences[firstOcc.place.index]
  const firstId = firstOcc && firstSentence ? `${firstOcc.place.book.id}/${firstSentence.id}` : ''
  const varied = r.kind === 'word' && r.occurrences.some((o) => o.meaning && o.meaning !== r.meaning)
  return (
    <Sheet>
      <CardPad>
        <TopRow>
          <div className="head">
            {reading && reading !== r.query && (
              <ReadingLine data-reading="">
                <BookText lang={lang}>{reading}</BookText>
              </ReadingLine>
            )}
            <HeadWord data-testid={ids.lookup.query} data-long={lang.width(r.query) > 6 ? '' : undefined}>
              <BookText lang={lang}>{r.kind === 'phrase' && r.parts.length > 0 && lang.readingAbove ? r.parts.map((p) => <Ruby key={p.n} text={p.text} reading={p.reading} lang={lang} />) : r.query}</BookText>
            </HeadWord>
          </div>
          <TopActions r={r} writing={writing} />
        </TopRow>
        <Keyline>
          <TagWrap data-class={wordClass(r)}>
            {known ? (
              <WordTags lang={r.lang} native={native} word={{ lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }} />
            ) : (
              <Term id={r.kind} tinted>
                {t(`common:kind.${r.kind}`)}
              </Term>
            )}
          </TagWrap>
          <CoreMeaning data-testid={ids.lookup.meaning} data-state={meaning}>
            {r.here && r.meaning && <HereCaption>{t('here')}</HereCaption>}
            {meaning === 'here' ? r.meaning : meaning === 'waiting' ? <Bone width={7} /> : t('unknown')}
          </CoreMeaning>
        </Keyline>
        {spots.length > 0 && (
          <Spots>
            {spots.map((spot) => (
              <WordSpot key={spot.word.at[0]} spot={spot} lang={lang} native={native} />
            ))}
          </Spots>
        )}
        {r.note && (
          <BriefNote>
            {r.note.split('\n').map((line) => (
              <p key={line}>{line}</p>
            ))}
          </BriefNote>
        )}
      </CardPad>
      {firstOcc && firstSentence && (
        <MatchedSource data-testid={ids.lookup.place} data-id={firstId}>
          <div className="bar">
            <SourceButton testId={ids.lookup.toBook} edge="start" icon="book" iconEnd="chevronRight" aria-label={t('action.goTo', { title: firstOcc.place.book.title, n: firstOcc.place.index + 1 })} onClick={() => go(paths.read(firstOcc.place.book.id), { state: { sentenceId: firstSentence.id } })}>
              <span>
                {firstOcc.place.book.title} · {t('common:sentenceNumber', { n: firstOcc.place.index + 1 })}
              </span>
            </SourceButton>
            <IconButton testId={ids.lookup.placePlay} data-id={firstId} icon="speak" size="medium" label={t('action.listen')} onClick={() => playClip(clipOf(firstOcc.place.book, firstOcc.place.index))} />
          </div>
          {varied && firstOcc.meaning && <p className="sense-here">{firstOcc.meaning}</p>}
          <BookText as="p" className="quote" lang={firstOcc.place.book.lang}>
            <Marked parts={firstOcc.line} />
          </BookText>
          {firstOcc.place.book.record.explainLang === native && firstSentence.translation && <p className="tr">{firstSentence.translation}</p>}
        </MatchedSource>
      )}
    </Sheet>
  )
}

const TokenGrid = styled('div')({
  '@media (max-width:599.95px)': { '&&': { padding: '4px 0 6px', gridTemplateColumns: 'repeat(auto-fit,minmax(min(144px,100%),1fr))' } },
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(156px, 100%), 1fr))',
  gap: '0 10px',
  padding: '4px 12px 6px',
  '@container lookup-main (min-width: 560px)': { padding: '6px 18px 8px', gap: '0 16px' },
})
const TokenCell = styled('div')({
  position: 'relative',
  minWidth: 0,
  borderBottom: `1px solid color-mix(in srgb, ${role('outline-variant')} 70%, transparent)`,
  ...wordColors(),
  '& > .speak': {
    position: 'absolute',
    top: 4,
    right: -2,
    color: `var(--word, ${role('primary')})`,
  },
})
const TokenButton = styled(Pressable)({
  width: '100%',
  minHeight: 68,
  padding: '10px 38px 12px 6px',
  borderRadius: radius.row,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 3,
  '&[data-on]': { background: `var(--word-container, ${role('secondary-container')})` },
  '& .read': { fontSize: typeSize.labelSmall, lineHeight: '16px', minHeight: 16, color: role('on-surface-variant') },
  '& .main': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 7px', minWidth: 0 },
  '& .word': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600, color: `var(--word, ${role('on-surface')})`, overflowWrap: 'anywhere' },
  '& .gloss': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface') },
})
const BareToken = styled('div')({
  minHeight: 68,
  padding: '10px 6px 12px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 3,
  '& .read': { fontSize: typeSize.labelSmall, lineHeight: '16px', minHeight: 16, color: role('on-surface-variant') },
  '& .word': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600, color: role('on-surface') },
})

function TokenBreakdown({ r, asking = false, title }: { r: ResultView; asking?: boolean; title: string }) {
  const { t } = useTranslation('lookup')
  const on = useLookup((s) => s.part)
  const native = nativeOf(r)
  const parts = r.parts.filter((p) => hasLetters(p.text))
  if (!parts.length) return null
  const labelFor = (p: PartView) => p.lemma || p.text
  return (
    <section>
      <SecHead>
        <h2>{title}</h2>
      </SecHead>
      <Sheet>
        <TokenGrid>
          {parts.map((p) => {
            const cls = wordClass(p)
            const head = labelFor(p)
            const read = p.lemmaReading ?? (head === p.text ? p.reading : '') ?? ''
            const small = isFunctionWord(p)
            const meaning = brief(p.meaning)
            if (p.bare)
              return (
                <TokenCell key={p.n} data-class={cls}>
                  <BareToken>
                    <span className="read" />
                    <BookText as="span" className="word" lang={r.lang}>
                      {p.text}
                    </BookText>
                  </BareToken>
                </TokenCell>
              )
            return (
              <TokenCell key={p.n} data-class={cls}>
                <TokenButton data-testid={ids.lookup.part} data-id={p.n} data-on={on === p.n || undefined} aria-expanded={on === p.n} onClick={() => lookup.togglePart(p.n)}>
                  <BookText as="span" className="read" lang={r.lang}>
                    {read !== head ? read : ''}
                  </BookText>
                  <span className="main">
                    <BookText as="span" className="word" lang={r.lang}>
                      {head}
                    </BookText>
                    <span className="gloss">{meaning || (asking && !small && p.pos !== 'X' ? <Bone width={2.4} /> : '')}</span>
                  </span>
                  <WordTags lang={r.lang} native={native} word={{ lemma: head, reading: read || undefined, pos: p.pos, type: p.type }} />
                </TokenButton>
                <span className="speak">
                  <SpeakWord testId={ids.lookup.tokenSpeak} lang={r.lang} word={{ lemma: head, reading: read || undefined, pos: p.pos, type: p.type }} />
                </span>
              </TokenCell>
            )
          })}
        </TokenGrid>
        {on !== null && (
          <div style={{ padding: '0 14px 14px' }}>
            <PartDetail r={r} />
          </div>
        )}
        {r.kind === 'image' && <span style={{ display: 'none' }}>{t('section.wordsHint')}</span>}
      </Sheet>
    </section>
  )
}

function SentenceAnswerCard({ whole, writing }: { whole: Whole; writing: boolean }) {
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const go = useGo()
  const { r, asking, slow, trouble, offer, ask } = whole
  const { place } = r
  const sentence = place?.book.sentences[place.index]
  return (
    <Sheet>
      <CardPad>
        <TopRow style={{ alignItems: 'center', marginBottom: 6 }}>
          <div className="head">
            {place && sentence ? (
              <SourceButton testId={ids.lookup.toBook} edge="start" icon="book" iconEnd="chevronRight" sx={{ height: 40, minHeight: 44, mt: -0.5 }} aria-label={t('action.goTo', { title: place.book.title, n: place.index + 1 })} onClick={() => go(paths.read(place.book.id), { state: { sentenceId: sentence.id } })}>
                <span>
                  {place.book.title} · {t('common:sentenceNumber', { n: place.index + 1 })}
                </span>
              </SourceButton>
            ) : (
              <ReadingLine style={{ marginBottom: 0 }}>{t('common:kind.sentence')}</ReadingLine>
            )}
          </div>
          <TopActions r={r} writing={writing} />
        </TopRow>
        <SentenceTitle data-testid={ids.lookup.query}>
          <BookText lang={r.lang}>{r.query}</BookText>
        </SentenceTitle>
        <CoreMeaning
          as="div"
          data-testid={ids.lookup.meaning}
          data-state={whole.meaning}
          sx={{ mt: 1.5, '@media (max-width:599.95px)': { fontSize: typeSize.body, lineHeight: 1.75, fontWeight: 400, color: role('on-surface-variant'), paddingLeft: '14px', borderLeft: `2px solid color-mix(in srgb,${role('primary')} 27%,transparent)` } }}
        >
          {r.meaning || (asking ? <Asking slow={slow} /> : trouble ? <span data-testid={ids.explain.trouble}>{t(`explain:trouble.${trouble}`)}</span> : t('noTranslation'))}
          {trouble && <TroubleButtons trouble={trouble} onRetry={ask} />}
          {offer && (
            <Button testId={ids.lookup.detail} variant="tonal" icon="spark" onClick={ask} sx={{ display: 'flex', mt: 1.5 }}>
              {t('explain:askSentence')}
            </Button>
          )}
        </CoreMeaning>
      </CardPad>
    </Sheet>
  )
}

const PictureHead = styled('div')({
  '@media (max-width:599.95px)': { '&&': { padding: '12px 0 8px' }, '& > h1': { fontSize: typeSize.title } },
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '12px 18px 8px',
  '@container lookup-main (min-width: 560px)': { padding: '14px 22px 10px' },
  '& > h1': { flex: 1, minWidth: 0, fontSize: typeSize.subtitleLarge, lineHeight: '28px', fontWeight: 600, color: role('on-surface') },
  '& > small': { fontSize: typeSize.captionSmall, color: role('on-surface-variant') },
})
const PictureGrid = styled('div')({
  '@media (max-width:599.95px)': { padding: '0 0 12px', gap: 20 },
  display: 'grid',
  gap: 12,
  padding: '0 16px 16px',
  '@container lookup-main (min-width: 600px)': {
    gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)',
    gap: 18,
    alignItems: 'start',
    padding: '0 22px 20px',
  },
})
const PictureBox = styled('div')({
  position: 'relative',
  borderRadius: radius.field,
  overflow: 'hidden',
  background: role('surface-container'),
  display: 'grid',
  placeItems: 'center',
  minHeight: 140,
  '& u': { position: 'absolute', borderRadius: radius.book, transition: 'background .18s, box-shadow .18s' },
  '& u[data-on]': { background: `color-mix(in srgb, ${role('accent')} 36%, transparent)`, boxShadow: `0 0 0 2px ${role('accent')}` },
  '& .gone': { padding: 24, fontSize: typeSize.caption, color: role('on-surface-variant') },
})
const LineHeading = styled('h2')({
  '@media (max-width:599.95px)': { fontSize: typeSize.body, color: role('on-surface'), marginBottom: 8 },
  fontSize: typeSize.caption,
  lineHeight: '20px',
  fontWeight: 600,
  color: role('on-surface-variant'),
  marginBottom: 4,
  '@container lookup-main (min-width: 600px)': { display: 'none' },
})
const PictureLines = styled('ul')({
  display: 'flex',
  flexDirection: 'column',
  '& > li + li': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 70%, transparent)` },
})
const PictureLine = styled(Pressable)({
  width: '100%',
  minHeight: 54,
  padding: '10px 10px 10px 12px',
  borderRadius: radius.row,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  '& > .text': { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  '& .orig': { fontSize: typeSize.bodyLarge, lineHeight: '24px', fontWeight: 600, color: role('on-surface'), overflowWrap: 'anywhere' },
  '& .tr': { fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant'), overflowWrap: 'anywhere' },
  '& > svg': { flex: 'none', color: role('primary') },
  '&[data-on]': { backgroundColor: role('secondary-container'), '& .orig, & .tr, & > svg': { color: role('on-secondary-container') } },
})
const PictureSummary = styled('p')({
  '@media (max-width:599.95px)': { '&&': { padding: '0 0 16px', fontSize: typeSize.body, lineHeight: 1.65 } },
  padding: '0 18px 14px',
  '@container lookup-main (min-width: 560px)': { padding: '0 22px 16px' },
  fontSize: typeSize.bodySmall,
  lineHeight: '22px',
  color: role('on-surface-variant'),
  textWrap: 'pretty',
})
const HiddenText = styled('span')(visuallyHidden)

function PictureAnswerCard({ r, writing }: { r: ResultView; writing: boolean }) {
  const { t } = useTranslation('lookup')
  const [large, setLarge] = useState(false)
  const [line, setLine] = useState<number | null>(null)
  const { src, own } = usePicture(r.image)
  return (
    <Sheet>
      <PictureHead>
        <h1>{t('image.heading')}</h1>
        {!own && <small>{t('image.sample')}</small>}
        <TopActions r={r} writing={writing} hideSpeak />
      </PictureHead>
      <HiddenText data-testid={ids.lookup.query}>{r.query}</HiddenText>
      {r.meaning && <PictureSummary data-testid={ids.lookup.meaning}>{r.meaning}</PictureSummary>}
      <PictureGrid>
        <PictureBox>
          {src ? (
            <>
              <OwnPicture>
                <img src={src} alt={own ? t('image.yours') : t('image.notice')} />
                {r.lines.map(({ box, text }, n) => box && <u key={text} data-on={line === n || undefined} style={{ left: `${box[0]}%`, top: `${box[1]}%`, width: `${box[2]}%`, height: `${box[3]}%` }} onPointerEnter={() => setLine(n)} onPointerLeave={() => setLine(null)} />)}
              </OwnPicture>
              <Button testId={ids.lookup.zoom} variant="tonal" sx={{ position: 'absolute', bottom: 8, right: 8 }} onClick={() => setLarge(true)}>
                {t('image.zoom')}
              </Button>
              <Dialog open={large} testId={ids.lookup.enlarged} size="wide" title={t('image.zoom')} onClose={() => setLarge(false)} closeId={ids.lookup.zoomClose}>
                <img src={src} alt={own ? t('image.yours') : t('image.notice')} style={{ width: '100%', height: 'auto' }} />
              </Dialog>
            </>
          ) : (
            src === null && <p className="gone">{t('image.gone')}</p>
          )}
        </PictureBox>
        <div>
          {r.lines.length > 0 && <LineHeading>{t('section.lines')}</LineHeading>}
          <PictureLines>
            {r.lines.map(({ text, meaning }, n) => (
              <li key={text}>
                <PictureLine
                  data-testid={ids.lookup.line}
                  data-id={n}
                  data-on={line === n || undefined}
                  onPointerEnter={() => setLine(n)}
                  onPointerLeave={() => setLine(null)}
                  onFocus={() => setLine(n)}
                  onBlur={() => setLine(null)}
                  onClick={() => {
                    setLine(n)
                    playClip({ text, lang: r.lang })
                  }}
                >
                  <span className="text">
                    <BookText as="span" className="orig" lang={r.lang}>
                      {text}
                    </BookText>
                    <span className="tr">{meaning}</span>
                  </span>
                  <Icon name="speak" size={20} />
                </PictureLine>
              </li>
            ))}
          </PictureLines>
        </div>
      </PictureGrid>
    </Sheet>
  )
}

const SenseItem = styled('div')({
  position: 'relative',
  padding: '15px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '16px 24px' },
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  '& + &': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` },
  '& > .body': { flex: 1, minWidth: 0 },
  '& h3': { fontSize: typeSize.bodySmall, lineHeight: '22px', fontWeight: 600, color: role('on-surface'), marginBottom: 6, '& > span': { marginLeft: 8, verticalAlign: 1 } },
  '& q': {
    display: 'block',
    fontSize: typeSize.subtitle,
    lineHeight: 1.7,
    fontWeight: 500,
    color: role('on-surface'),
    overflowWrap: 'anywhere',
    '& mark': { background: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.joint, padding: '0 2px' },
  },
  '& p': { marginTop: 5, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& > button': { flex: 'none', margin: '-6px -10px 0 0', color: role('primary') },
})

function StandaloneSenses({ whole }: { whole: Whole }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { r, asking, slow, trouble, offer, ask } = whole
  const lang = language(r.lang)
  const terms = termsOf(r.lang, nativeOf(r))
  if (offer)
    return (
      <section>
        <SecHead>
          <h2>{t('section.usageExamples')}</h2>
        </SecHead>
        <Sheet>
          <CardPad>
            <p style={{ fontSize: typeSize.bodySmall, color: role('on-surface-variant') }}>{t('explain:offer')}</p>
            <Button testId={ids.lookup.detail} variant="tonal" icon="spark" onClick={ask} sx={{ mt: 1.5 }}>
              {t('explain:detail')}
            </Button>
          </CardPad>
        </Sheet>
      </section>
    )
  if (!r.senses.length && !asking && !trouble) return null
  return (
    <section>
      <SecHead>
        <h2>{!asking && r.senses.length && !r.senses.some((s) => s.meaning) ? t('section.examples') : t('section.usageExamples')}</h2>
      </SecHead>
      <Sheet>
        {r.senses.map((s) => (
          <SenseItem key={s.text} data-testid={ids.lookup.sense}>
            <div className="body">
              {s.meaning && (
                <h3>
                  {s.meaning}
                  {!!s.uses?.length && (
                    <TermRow lang={terms.lang} data-testid={ids.lookup.senseUse}>
                      <Term id="use">{terms.use(s.uses)}</Term>
                    </TermRow>
                  )}
                </h3>
              )}
              <BookText as="q" lang={lang}>
                <Marked parts={markText(s.text, r.query)} />
              </BookText>
              {s.translation && <p>{s.translation}</p>}
            </div>
            <IconButton testId={ids.lookup.sensePlay} icon="speak" size="medium" label={t('action.listen')} onClick={() => playClip({ text: s.text, lang: r.lang })} />
          </SenseItem>
        ))}
        {asking && !r.senses.some((s) => s.meaning) && (
          <CardPad>
            <Asking slow={slow} what={r.kind === 'word' ? 'askingWord' : 'askingAnswer'} />
            <div style={{ marginTop: 12, display: 'grid', gap: 14 }}>
              <SkeletonLines widths={[34, 88, 61]} />
              <SkeletonLines widths={[28, 79, 54]} />
            </div>
          </CardPad>
        )}
        {trouble && !asking && (
          <CardPad data-testid={ids.explain.trouble} data-id={trouble}>
            <p style={{ fontSize: typeSize.bodySmall, color: role('on-surface-variant') }}>{trouble === 'key' ? t('explain:more') : t(`explain:trouble.${trouble}`)}</p>
            <TroubleButtons trouble={trouble} onRetry={ask} />
          </CardPad>
        )}
      </Sheet>
    </section>
  )
}

const MoreSourceItem = styled('div')({
  padding: '15px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '16px 24px' },
  '& + &': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` },
  '& .quote': {
    display: 'block',
    fontSize: typeSize.subtitle,
    lineHeight: 1.75,
    fontWeight: 500,
    overflowWrap: 'anywhere',
    '& mark': { background: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.joint, padding: '0 2px' },
  },
  '& .tr': { marginTop: 6, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') },
  '& .foot': { display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 },
})
const PlaceOpen = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
  padding: '0 8px 0 4px',
  marginRight: 'auto',
  fontSize: typeSize.caption,
  fontWeight: 500,
  color: role('on-surface'),
  '& > svg': { color: role('on-surface-variant') },
})

const MOST = 6
function MoreSources({ r }: { r: ResultView }) {
  const { t } = useTranslation(['lookup', 'common'])
  const go = useGo()
  const { list: far, incomplete, retry } = useFarPlaces(r.lang, r.kind === 'word' ? r.query : null)
  // 第一处已经在顶部结果卡里展示，这里列出其余出现位置
  const rest = r.occurrences.slice(1)
  const total = r.total + far.length
  if (!rest.length && !far.length) return incomplete ? <Incomplete retry={retry} /> : null
  return (
    <section>
      <SecHead>
        <h2>{t('section.source')}</h2>
        {total > 1 && <small>{t('section.places', { count: total })}</small>}
      </SecHead>
      <Sheet>
        {incomplete && (
          <CardPad>
            <Incomplete retry={retry} />
          </CardPad>
        )}
        {rest.map(({ place: { book, index }, line }) => {
          const s = book.sentences[index]
          if (!s) return null
          const id = `${book.id}/${s.id}`
          return (
            <MoreSourceItem key={id} data-testid={ids.lookup.place} data-id={id}>
              <BookText as="p" className="quote" lang={book.lang}>
                <Marked parts={line} />
              </BookText>
              {book.record.explainLang === nativeOf(r) && s.translation && <p className="tr">{s.translation}</p>}
              <Strip look="places" lengths={stripLengths(book)} at={-1} marks={new Set([index])} />
              <div className="foot">
                <Seal face={faceOf(book)} size={24} />
                <PlaceOpen data-testid={ids.lookup.placeOpen} data-id={id} aria-label={t('action.goTo', { title: book.title, n: index + 1 })} onClick={() => go(paths.read(book.id), { state: { sentenceId: s.id } })}>
                  <BookText lang={book.lang}>{book.title}</BookText>
                  <span>{t('common:sentenceNumber', { n: index + 1 })}</span>
                  <Icon name="chevronRight" size={16} />
                </PlaceOpen>
                <IconButton testId={ids.lookup.placePlay} data-id={id} icon="speak" size="medium" label={t('action.listen')} onClick={() => playClip(clipOf(book, index))} />
              </div>
            </MoreSourceItem>
          )
        })}
        {far.slice(0, Math.max(0, MOST - r.occurrences.length)).map(({ book, index, id, text }) => (
          <MoreSourceItem key={`${book.id}/${id}`} data-testid={ids.lookup.place} data-id={`${book.id}/${id}`}>
            <BookText as="p" className="quote" lang={book.lang}>
              <Marked parts={markText(text, r.query)} />
            </BookText>
            <Strip look="places" lengths={stripLengths(book)} at={-1} marks={new Set([index])} />
            <div className="foot">
              <Seal face={faceOf(book)} size={24} />
              <PlaceOpen data-testid={ids.lookup.placeOpen} data-id={`${book.id}/${id}`} aria-label={t('action.goTo', { title: book.title, n: index + 1 })} onClick={() => go(paths.read(book.id), { state: { sentenceId: id } })}>
                <BookText lang={book.lang}>{book.title}</BookText>
                <span>{t('common:sentenceNumber', { n: index + 1 })}</span>
                <Icon name="chevronRight" size={16} />
              </PlaceOpen>
              <IconButton testId={ids.lookup.placePlay} data-id={`${book.id}/${id}`} icon="speak" size="medium" label={t('action.listen')} onClick={() => playClip(clipOf(book, index, text))} />
            </div>
          </MoreSourceItem>
        ))}
      </Sheet>
    </section>
  )
}

const GrammarItem = styled('li')({
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  padding: '14px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '15px 24px' },
  '& + &': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` },
  '& > div': { flex: 1, minWidth: 0 },
  '& b': { fontSize: typeSize.bodyLarge, lineHeight: '26px', fontWeight: 600, marginRight: 10 },
  '& span': { fontSize: typeSize.bodySmall, lineHeight: '24px' },
  '& p': { marginTop: 4, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') },
  '& > button': { margin: '-6px -10px 0 0' },
})
const StructureBox = styled('div')({
  padding: '15px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '16px 24px' },
  '& p': { fontSize: typeSize.bodySmall, lineHeight: '26px', color: role('on-surface'), textWrap: 'pretty' },
  '& p + p': { marginTop: 8, color: role('on-surface-variant') },
  '& + ul': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` },
})

function StandaloneGrammar({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const showStructure = (r.kind === 'sentence' || r.kind === 'image') && !!r.note
  if (!showStructure && !r.grammar.length) return null
  const heading = showStructure && r.grammar.length ? t('section.structureGrammar') : showStructure ? (r.kind === 'image' ? t('section.picture') : t('section.structureGrammar')) : t('section.grammar')
  return (
    <section>
      <SecHead>
        <h2>{heading}</h2>
      </SecHead>
      <Sheet>
        {showStructure && (
          <StructureBox>
            {r.note.split('\n').map((line) => (
              <p key={line}>{line}</p>
            ))}
          </StructureBox>
        )}
        {r.grammar.length > 0 && (
          <ul>
            {r.grammar.map((g) => (
              <GrammarItem key={g.title} data-testid={ids.lookup.grammar} data-id={g.title}>
                <div>
                  <BookText as="b" lang={r.lang}>
                    {g.title}
                  </BookText>
                  <span>{g.meaning}</span>
                  {g.detail && <p>{g.detail}</p>}
                </div>
                <SaveButton draft={grammarIn(r, g)} testId={ids.lookup.grammarSave} size="medium" label={t('action.favoriteGrammar')} />
              </GrammarItem>
            ))}
          </ul>
        )}
      </Sheet>
    </section>
  )
}

function StandaloneSurroundings({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const { place } = r
  if (r.kind !== 'sentence' || !place || place.book.sentences.length < 2) return null
  const { book, index } = place
  const { space } = book.lang
  const near = (from: number, to: number) => book.sentences.slice(Math.max(0, from), Math.max(0, to)).filter((s) => s !== undefined)
  return (
    <section>
      <SecHead>
        <h2>{t('section.context')}</h2>
      </SecHead>
      <Sheet>
        <CardPad>
          <BookText as="p" lang={book.lang} style={{ fontSize: typeSize.subtitle, lineHeight: 1.85 }}>
            {near(index - 2, index).map((s) => (
              <span key={s.id} style={{ color: role('on-surface-variant') }}>
                {s.text}
                {space}
              </span>
            ))}
            <span>{r.query}</span>
            {space}
            {near(index + 1, index + 3).map((s) => (
              <span key={s.id} style={{ color: role('on-surface-variant') }}>
                {s.text}
                {space}
              </span>
            ))}
          </BookText>
          <div style={{ marginTop: 14 }}>
            <Strip look="places" lengths={stripLengths(book)} at={-1} marks={new Set([index])} />
          </div>
        </CardPad>
      </Sheet>
    </section>
  )
}

const RelatedRow = styled(Pressable)({
  width: '100%',
  minHeight: 54,
  padding: '11px 16px',
  '@container lookup-main (min-width: 560px)': { padding: '12px 22px' },
  borderRadius: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  '& > .body': { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  '& .top': { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  '& b': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600 },
  '& small': { fontSize: typeSize.labelSmall, color: role('on-surface-variant') },
  '& .meaning': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > svg': { flex: 'none', color: role('on-surface-variant') },
})

function StandaloneRelated({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const state = useData((s) => s)
  const open = useOpenResult()
  if (!r.related.length) return null
  return (
    <section>
      <SecHead>
        <h2>{t('section.related')}</h2>
      </SecHead>
      <Sheet>
        <ul>
          {r.related.map((n, i) => (
            <li key={n.text} style={i > 0 ? { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` } : undefined}>
              <RelatedRow data-testid={ids.lookup.related} data-id={n.text} onClick={() => open(relatedRef(state, r, n))}>
                <span className="body">
                  <span className="top">
                    <BookText as="b" lang={r.lang}>
                      {n.text}
                    </BookText>
                    {n.reading && n.reading !== n.text && (
                      <BookText as="small" lang={r.lang}>
                        {n.reading}
                      </BookText>
                    )}
                  </span>
                  <span className="meaning">{n.meaning}</span>
                </span>
                <Icon name="chevronRight" size={16} />
              </RelatedRow>
            </li>
          ))}
        </ul>
      </Sheet>
    </section>
  )
}

const AnswerCard = styled(Sheet)({
  padding: '15px 18px',
  '@container lookup-main (min-width: 560px)': { padding: '16px 22px' },
  '& + &': { marginTop: 10 },
  '& > .q': {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    '& > b': { flex: 1, minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 600, color: role('primary') },
    '& > button:last-of-type': { marginRight: -8 },
  },
  '& > p': { marginTop: 6, fontSize: typeSize.bodySmall, lineHeight: '26px', color: role('on-surface'), whiteSpace: 'pre-line', overflowWrap: 'anywhere' },
  '& > .save-note': { marginTop: 6 },
})
const SuggestionBtn = styled(Pressable)({
  width: '100%',
  minHeight: 50,
  padding: '11px 16px',
  '@container lookup-main (min-width: 560px)': { padding: '12px 20px' },
  borderRadius: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  fontSize: typeSize.bodySmall,
  lineHeight: '22px',
  color: role('primary'),
  '& > .text': { flex: 1, minWidth: 0 },
  '& > small': { fontSize: typeSize.labelSmall, color: role('on-surface-variant'), flex: 'none' },
  '& > svg': { flex: 'none', color: role('on-surface-variant') },
})

function useFollowUpSuggestions(r: ResultView): { question: string; answer: string }[] {
  const { t } = useTranslation('lookup')
  if (r.followUps.length) return r.followUps
  const list = {
    sentence: [t('followUp.suggest.tone'), t('followUp.suggest.spoken')],
    grammar: [t('followUp.suggest.compare', { text: r.query })],
    image: [],
    word: [t('followUp.suggest.casual', { text: r.query }), t('followUp.suggest.similar')],
    phrase: [t('followUp.suggest.casual', { text: r.query }), t('followUp.suggest.similar')],
  }[r.kind]
  return list.map((question) => ({ question, answer: '' }))
}

function AnsweredCard({ r, talk }: { r: ResultView; talk: Talk }) {
  const { t } = useTranslation(['lookup', 'common'])
  const note = useData((s) => s.records.notes.get(r.draft.id)?.text ?? '')
  const [folded, setFolded] = useState(false)
  const mine = `${talk.question}\n${talk.answer}`
  const saved = note.includes(mine)
  const save = () => toast(t('followUp.saved'), { label: t('common:action.undo'), run: run(setNote({ favorite: r.draft, text: [note, mine].filter(Boolean).join('\n\n') })) })
  const remove = () => void withUndo(() => dropTalk(r, talk.question), t('followUp.removed'), t('common:action.undo'), { area: 'lookup', level: 'error', code: 'lookup.failed' })
  return (
    <AnswerCard data-testid={ids.lookup.answer} data-state="done">
      <div className="q">
        <b>{talk.question}</b>
        <Button testId={ids.lookup.fold} onClick={() => setFolded(!folded)}>
          {t(folded ? 'followUp.expand' : 'followUp.fold')}
        </Button>
        <IconButton testId={ids.lookup.answerRemove} icon="delete" size="small" label={t('followUp.remove', { question: talk.question })} hint={t('followUp.removeShort')} onClick={remove} />
      </div>
      {!folded && <p>{talk.answer}</p>}
      <div className="save-note">
        <Button testId={ids.lookup.answerSave} edge="start" icon="note" disabled={saved} onClick={save}>
          {saved ? t('followUp.saved') : t('followUp.save')}
        </Button>
      </div>
    </AnswerCard>
  )
}

function AskedCard({ question, now, onRetry }: { question: string; now: Answering; onRetry(): void }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const slow = useSlow(now.code || now.text ? null : now.since)
  const trouble = now.code ? troubleOf(now.code) : null
  return (
    <AnswerCard data-testid={ids.lookup.answer} data-state={trouble ? 'error' : now.done ? 'done' : 'waiting'}>
      <div className="q">
        <b>{question}</b>
      </div>
      {trouble ? (
        <>
          <p>{trouble === 'key' ? t('error.askKey') : t(`explain:trouble.${trouble}`)}</p>
          <TroubleButtons trouble={trouble} onRetry={onRetry} />
        </>
      ) : (
        <p>{now.text || <Asking slow={slow} what="thinking" />}</p>
      )}
    </AnswerCard>
  )
}

export function useStandaloneFollowUp(r: ResultView) {
  const [text, setText] = useState('')
  const anchorRef = useRef<HTMLDivElement>(null)
  const rows = useAnswerRows(talkKey(nativeOf(r), r))
  const talks = rows?.find((x) => x.key === talkKey(nativeOf(r), r))?.talks ?? []
  const start = talkIn(r, '')
  const known = new Set(talks.map((x) => x.question))
  const asked = Object.entries(
    useStore(
      answering,
      useShallow((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(start)))),
    ),
  ).flatMap(([key, now]) => (known.has(key.slice(start.length)) ? [] : [{ key, now, question: key.slice(start.length) }]))
  const suggestions = useFollowUpSuggestions(r).filter((x) => !known.has(x.question) && !asked.some((a) => a.question === x.question))
  const ask = (question: string) => {
    const q = question.trim()
    if (!q || known.has(q)) return
    const key = talkIn(r, q)
    const current = answering.getState()[key]
    if (current && !current.code) return
    if (current) forgetAnswer(key)
    requestAnimationFrame(() => anchorRef.current?.scrollIntoView({ block: 'nearest' }))
    void background(
      async () => {
        await askMore(r, q)
        setText((value) => (value.trim() === q ? '' : value))
      },
      { area: 'lookup', level: 'error', code: 'lookup.failed', visible: true },
    )
  }
  const canSend = !!text.trim() && !known.has(text.trim()) && !asked.some((a) => a.question === text.trim() && !a.now.code)
  return { text, setText, talks, asked, suggestions, ask, canSend, anchorRef }
}

const FollowDock = styled('div')({
  '@media (max-width:599.95px)': { background: role('paper') },
  flex: 'none',
  background: role('surface'),
  borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 55%, transparent)`,
  padding: '8px 16px 12px',
  '@container lookup-main (min-width: 560px)': { padding: '10px 24px 16px' },
})
const FollowPill = styled('form')({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 48,
  padding: '3px 5px 3px 14px',
  borderRadius: corner.surface,
  background: role('paper'),
  border: `1px solid color-mix(in srgb, ${role('primary')} 22%, ${role('outline-variant')})`,
  transition: 'border-color .16s ease, box-shadow .16s ease',
  '&:focus-within': {
    borderColor: role('primary'),
    boxShadow: `0 0 0 2px color-mix(in srgb, ${role('primary')} 14%, transparent)`,
  },
  '& > svg': { flex: 'none', color: role('primary') },
})
const FollowInput = styled(TextInput)({
  flex: 1,
  minWidth: 0,
  minHeight: 44,
  '& .MuiInputBase-input': {
    fontSize: typeSize.bodySmall,
    lineHeight: '22px',
    padding: '10px 0',
    outline: 'none',
    caretColor: role('primary'),
  },
  '& .MuiInputBase-input::placeholder': {
    color: role('on-surface-variant'),
    opacity: 0.9,
  },
})
const FollowSend = styled(IconButton)({
  width: 40,
  height: 40,
  borderRadius: '50%',
  backgroundColor: role('primary'),
  color: role('on-primary'),
  '&:hover': { backgroundColor: role('primary') },
  '&.Mui-disabled': {
    opacity: 1,
    backgroundColor: `light-dark(${role('surface-container')}, ${role('surface-container-high')})`,
    color: role('on-surface-variant'),
  },
})

/** 结果页底部的独立追问输入条，与顶部新查询框清晰区分 */
export function StandaloneFollowUpDock({ r, state }: { r: ResultView; state: ReturnType<typeof useStandaloneFollowUp> }) {
  const { t } = useTranslation('lookup')
  const placeholder = r.kind === 'image' ? t('followUp.aboutImage') : r.kind === 'sentence' ? t('followUp.aboutSentence') : t('followUp.about', { query: r.query })
  return (
    <FollowDock>
      <FollowPill
        onSubmit={(e) => {
          e.preventDefault()
          state.ask(state.text)
        }}
      >
        <Icon name="ask" size={20} />
        <FollowInput
          testId={ids.lookup.question}
          label={placeholder}
          value={state.text}
          onChange={state.setText}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
          }}
          placeholder={placeholder}
          input={{ enterKeyHint: 'send' }}
        />
        <FollowSend testId={ids.lookup.askMore} disabled={!state.canSend} icon="send" type="submit" label={t('followUp.submit')} />
      </FollowPill>
    </FollowDock>
  )
}

const WideBody = styled('div')({
  display: 'grid',
  gap: 0,
  // 2560 超宽屏铺满并保持阅读行宽舒适
  '@container lookup-main (min-width: 1120px)': {
    gridTemplateColumns: 'minmax(0, 1.35fr) minmax(300px, 1fr)',
    gap: 28,
    alignItems: 'start',
  },
})

/** 手机文字详情中只有查询独有的交互留在这里。 */
export function PhoneResultExtras({ whole }: { whole: Whole }) {
  const { t } = useTranslation('lookup')
  const { r } = whole
  const sentence = r.kind === 'sentence'
  return (
    <>
      {sentence && <SentenceAnswerCard whole={whole} writing={false} />}
      {!sentence && !whole.study && <StandaloneSenses whole={whole} />}
      {whole.meaning === 'none' && !!r.query && <OtherLanguages query={r.query} native={nativeOf(r)} />}
      {r.parts.length >= (sentence ? 1 : 2) && <TokenBreakdown r={r} asking={whole.asking} title={t(sentence ? 'section.tokens' : 'section.parts')} />}
      {!sentence && <MoreSources r={r} />}
      <StandaloneSurroundings r={r} />
      <StandaloneGrammar r={r} />
      {sentence && <StandaloneRelated r={r} />}
    </>
  )
}

export function StandaloneResultBody({ whole, writing = false, followUp }: { whole: Whole; writing?: boolean; followUp: ReturnType<typeof useStandaloneFollowUp> }) {
  const { t } = useTranslation(['lookup', 'favorites'])
  const { r } = whole
  const saved = useIsSaved(r.draft.id)
  const conflict = useData((s) => !!s.records.notes.get(r.draft.id)?.others?.length)
  const full = r.kind === 'sentence' || r.kind === 'image'
  const notes = (saved || conflict) && (
    <section>
      <SecHead>
        <h2>{t('favorites:note.title')}</h2>
      </SecHead>
      <Sheet>
        <CardPad>
          <NoteAndTags key={r.draft.id} draft={r.draft} />
        </CardPad>
      </Sheet>
    </section>
  )
  const hasFollowItems = followUp.talks.length > 0 || followUp.asked.length > 0 || followUp.suggestions.length > 0
  return (
    <div data-testid={ids.lookup.result} data-id={r.query} data-kind={r.kind} data-state={writing || whole.asking ? 'waiting' : 'done'}>
      {conflict && <div style={{ marginBottom: 16 }}>{notes}</div>}
      {r.kind === 'image' ? <PictureAnswerCard r={r} writing={writing} /> : r.kind === 'sentence' ? <SentenceAnswerCard whole={whole} writing={writing} /> : <WordAnswerCard whole={whole} writing={writing} />}
      {!writing && whole.meaning === 'none' && r.query && (
        <div style={{ marginTop: 14 }}>
          <OtherLanguages query={r.query} native={nativeOf(r)} />
        </div>
      )}
      <WideBody>
        <div>
          {r.kind === 'sentence' && r.parts.length > 0 && <TokenBreakdown r={r} asking={whole.asking} title={t('section.tokens')} />}
          {r.kind !== 'sentence' && r.parts.length >= 2 && <TokenBreakdown r={r} title={r.kind === 'image' ? t('section.words') : t('section.parts')} />}
          {!full && whole.trouble !== 'key' && <StandaloneSenses whole={whole} />}
          {!full && <MoreSources r={r} />}
          {!full && whole.trouble === 'key' && <StandaloneSenses whole={whole} />}
          <StandaloneSurroundings r={r} />
          <StandaloneGrammar r={r} />
        </div>
        <div>
          <StandaloneRelated r={r} />
          {!writing && hasFollowItems && (
            <section ref={followUp.anchorRef}>
              <SecHead>
                <h2>{t('section.followUp')}</h2>
              </SecHead>
              <div aria-live="polite" style={{ display: 'grid', gap: 10 }}>
                {followUp.talks.map((x) => (
                  <AnsweredCard key={x.question} r={r} talk={x} />
                ))}
                {followUp.asked.map((a) => (
                  <AskedCard
                    key={a.key}
                    question={a.question}
                    now={a.now}
                    onRetry={() => {
                      forgetAnswer(a.key)
                      followUp.ask(a.question)
                    }}
                  />
                ))}
                {followUp.suggestions.length > 0 && (
                  <Sheet>
                    <ul>
                      {followUp.suggestions.map((x, i) => (
                        <li key={x.question} style={i > 0 ? { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)` } : undefined}>
                          <SuggestionBtn data-testid={ids.lookup.suggestion} data-id={x.question} onClick={() => (x.answer ? void background(() => keepTalk(r, x.question, x.answer), { area: 'lookup', level: 'error', code: 'lookup.failed' }) : followUp.ask(x.question))}>
                            <span className="text">{x.question}</span>
                            {x.answer && <small>{t('followUp.ready')}</small>}
                            <Icon name="chevronRight" size={16} />
                          </SuggestionBtn>
                        </li>
                      ))}
                    </ul>
                  </Sheet>
                )}
              </div>
            </section>
          )}
          {!conflict && notes}
        </div>
      </WideBody>
    </div>
  )
}
