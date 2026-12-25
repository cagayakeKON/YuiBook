import { styled } from '@mui/material/styles'
import { language, NATIVE } from '@yuibook/languages'
import { wordClass } from '@yuibook/shared'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, markText, nativeOf, type ResultView, type Sentence, spotsOf, useData, withSentence } from '../../data/index.ts'
import type { Clip } from '../../engine/playback.ts'
import { termsOf } from '../../i18n/terms.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, radius, role, typeSize, visuallyHidden, wordColors } from '../../theme/index.ts'
import { Bone, BookText, Button, Icon, Marked, type MarkedText, Pressable, Ruby, Seal, SkeletonLines, Term, TermRow } from '../../ui/index.ts'
import { Asking, TroubleButtons, useAutoAsk, useConnected, useExplain } from '../explain/index.ts'
import { Incomplete, useFarPlaces } from '../finding/index.ts'
import { clipOf, SpeakButton } from '../player/index.ts'
import { NoteAndTags, useIsSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordSpot, WordTags } from '../word/index.ts'
import { lengthStyle, Part, TwoColumns } from './Cards.tsx'
import { FollowUps } from './FollowUps.tsx'
import { PartDetail, PartGlosses } from './PartGlosses.tsx'
import { ResultHeader, wordsHere } from './ResultHeader.tsx'
import { Explanation, GrammarSection, Parts, Related, Surroundings } from './ResultSections.tsx'
import { useLookup } from './store.ts'
import { useResultMenu } from './useResultMenu.ts'
import { useCard, type Whole } from './useWhole.ts'
import { OtherLanguages } from './Waiting.tsx'

/** 本子里的一页：白纸上写着这个词、它的意思和当时那句话 */
const Card = styled('section')(({ theme }) => ({
  position: 'relative',
  padding: '20px 20px 14px',
  borderRadius: radius.inner,
  background: role('paper'),
  overflowWrap: 'anywhere',
  ...wordColors(),
  '--saved-bg': role('primary-container'),
  '& > .sound': { position: 'absolute', top: 12, right: 10, '--icon-fg': role('on-surface-variant'), '& button[data-state=sounding]': { '--icon-fg': `var(--word, ${role('primary')})` } },
  '& > .reading': { margin: 0, paddingRight: 44, fontSize: typeSize.bodySmall, lineHeight: '22px', color: role('on-surface-variant') },
  '& > h1': { paddingRight: 44, fontSize: 'max(24px,min(42px,calc(64cqi/var(--len))))', lineHeight: 1.35, fontWeight: 600, color: `var(--word, ${role('on-surface')})`, hyphens: 'auto' },
  [theme.containerQueries('page').up(620)]: { padding: '28px 32px 18px', '& > .sound': { top: 18, right: 20 } },
}))
const Meaning = styled('div')({
  marginTop: 8,
  fontSize: typeSize.titleSmall,
  lineHeight: '32px',
  textWrap: 'pretty',
  '& > small': { display: 'block', fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant') },
  '& > :not(small):not(:last-child)': { verticalAlign: 2, marginRight: 10 },
  '& [data-state=none]': { color: role('on-surface-variant') },
})
/** 怎么用、要留意什么。存的时候就有的，和意思写在一起 */
const Usage = styled('p')({ margin: '6px 0 0', fontSize: typeSize.body, lineHeight: '27px', color: role('on-surface-variant'), textWrap: 'pretty', whiteSpace: 'pre-line' })
/** 一句原文：前面的三角只念这一句，译文跟在下面 */
const Line = styled('div')({
  position: 'relative',
  paddingLeft: 28,
  '& button': { position: 'absolute', left: -12, top: -5, '--icon-fg': role('on-surface-variant'), '&[data-state=sounding]': { '--icon-fg': `var(--word, ${role('primary')})` } },
  '& > q': { display: 'block', fontSize: typeSize.subtitle, lineHeight: 1.85, fontWeight: 500, lineBreak: 'strict', quotes: 'none' },
  '& > q > mark': { background: 'none', boxShadow: 'none', color: `var(--word, ${role('primary')})`, fontWeight: 600 },
  '& > p': { margin: '4px 0 0', fontSize: typeSize.bodySmall, lineHeight: '26px', color: role('on-surface-variant'), textWrap: 'pretty' },
})
function Quote({ playId, clip, parts, translation }: { playId: string; clip: Clip; parts: MarkedText[]; translation?: string | undefined }) {
  return (
    <Line>
      <SpeakButton testId={playId} clip={clip} sentence iconSize={20} />
      <BookText as="q" lang={clip.lang}>
        <Marked parts={parts} />
      </BookText>
      {translation && <p>{translation}</p>}
    </Line>
  )
}
/** 当时那句话，和它在哪本书里 */
const Origin = styled('div')({ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${role('outline-variant')}` })
const Where = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0 10px',
  minHeight: 44,
  marginTop: 8,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  // 书名放不下就省略；连按钮也放不下时，按钮换到下一行
  '& > span': { flex: '1 1 180px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, '& > [lang]': ellipsis, '& > small': { flex: 'none', font: 'inherit' } },
  '& > .MuiButton-root': { flex: 'none', marginLeft: 'auto' },
})
/** 句子：每个词带着读音和意思，译文在下面 */
const SentenceCard = styled(Card)(({ theme }) => ({
  '--gloss-gap': '16px 4px',
  '& > h1': { paddingRight: 44, fontSize: 'clamp(20px,4.5cqi,26px)', lineHeight: 1.6, fontWeight: 500, hyphens: 'manual' },
  '& > .from': { marginTop: -8, paddingRight: 44 },
  '& > .translation': { marginTop: 16, fontSize: typeSize.subtitle, lineHeight: '30px', textWrap: 'pretty', '&[data-state=none]': { color: role('on-surface-variant') } },
  [theme.containerQueries('page').up(620)]: { '--gloss-text': 'clamp(24px,3.2cqi,34px)' },
}))
const Hidden = styled('h1')(visuallyHidden)
const Spots = styled('div')({ marginTop: 10, borderRadius: corner.tick })

/** 在哪本书的第几句，和回去的按钮 */
function Place({ r, bare = false }: { r: ResultView; bare?: boolean }) {
  const { t } = useTranslation(['lookup', 'common'])
  const { source, toBook } = useResultMenu(r)
  if (!source) return null
  const { book, index } = source.place
  return (
    <Where className="from">
      <span>
        <Seal face={faceOf(book)} size={24} />
        <BookText lang={book.lang}>{book.title}</BookText>
        <small>{t('common:sentenceNumber', { n: index + 1 })}</small>
      </span>
      {!bare && (
        <Button testId={ids.lookup.toBook} edge="end" iconEnd="chevronRight" onClick={toBook}>
          {t('action.toBook')}
        </Button>
      )}
    </Where>
  )
}

function WordPage({ whole }: { whole: Whole }) {
  const { r, meaning } = whole
  const { t } = useTranslation(['lookup', 'common'])
  const lang = language(r.lang)
  const native = r.explainLang ?? NATIVE
  const word = { lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }
  const facts = useWordFacts(r.lang, word)
  const known = r.kind === 'word' && (r.pos !== 'X' || !!r.type)
  const reading = r.kind === 'grammar' ? '' : r.reading || (known && facts.reading) || ''
  const first = r.occurrences[0]
  const s = first?.place.book.sentences[first.place.index]
  const spots = r.kind === 'word' && r.place && s ? spotsOf(s, wordsHere(r)) : []
  const own = ownExample(r)
  // 短语拆开了的，读音标在每个词自己的上面
  const joined = !r.parts.length || !lang.readingAbove
  return (
    <Card data-class={r.kind === 'word' ? wordClass(r) : undefined}>
      {joined && reading && reading !== r.query && (
        <BookText as="p" className="reading" lang={lang} data-reading="">
          {reading}
        </BookText>
      )}
      <BookText as="h1" lang={lang} data-testid={ids.lookup.query} style={lengthStyle(lang.width(r.query))}>
        {joined ? r.query : r.parts.map((p) => <Ruby key={p.n} text={p.text} reading={p.reading} lang={lang} />)}
      </BookText>
      <span className="sound">{r.kind === 'word' ? <SpeakWord testId={ids.lookup.speak} lang={r.lang} word={word} unusual={r.unusual} /> : <SpeakButton testId={ids.lookup.speak} clip={{ text: r.query, lang: r.lang, reading: r.reading }} />}</span>
      <Meaning>
        {r.here && r.meaning && r.senses.some((x) => x.meaning) && <small>{t('here')}</small>}
        {r.kind === 'word' && <WordTags lang={r.lang} native={native} word={word} />}
        <span data-testid={ids.lookup.meaning} data-state={meaning}>
          {meaning === 'here' ? r.meaning : meaning === 'waiting' ? <Bone width={7} /> : t('unknown')}
        </span>
      </Meaning>
      {r.note && r.note !== r.meaning && <Usage>{r.note}</Usage>}
      {spots.length > 0 && (
        <Spots>
          {spots.map((spot) => (
            <WordSpot key={spot.word.at[0]} spot={spot} lang={lang} native={native} />
          ))}
        </Spots>
      )}
      {first && s ? (
        <Origin data-testid={ids.lookup.place} data-id={`${first.place.book.id}/${s.id}`}>
          <Quote playId={ids.lookup.placePlay} clip={clipOf(first.place.book, first.place.index)} parts={first.line} translation={first.place.book.record.explainLang === nativeOf(r) ? s.translation : ''} />
          <Place r={r} />
        </Origin>
      ) : own ? (
        <Origin data-testid={ids.lookup.sense}>
          <Quote playId={ids.lookup.sensePlay} clip={{ text: own.text, lang: r.lang }} parts={markText(own.text, r.query)} translation={own.translation} />
          <Place r={r} />
        </Origin>
      ) : (
        <Place r={r} />
      )}
    </Card>
  )
}
/** 自己写的例句，和当时那句话一样写在词的下面，不再单列一段 */
const ownExample = (r: ResultView) => (!r.occurrences.length && r.senses[0]?.text && !r.senses[0].meaning ? r.senses[0] : null)

const Ruled = styled('ul')({
  padding: '2px 20px',
  borderRadius: radius.inner,
  background: role('paper'),
  overflowWrap: 'anywhere',
  '& > li': { padding: '14px 0 16px' },
  '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` },
  '& h3': { margin: '0 0 2px', fontSize: typeSize.body, lineHeight: '28px', fontWeight: 500, '& > span': { marginLeft: 8, verticalAlign: 1 } },
})
/** 存着的各种意思，各配一句。没有存着的，点了才去查 */
function Senses({ whole }: { whole: Whole }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { r, asking, slow, trouble, offer, ask } = whole
  const terms = termsOf(r.lang, nativeOf(r))
  const senses = r.senses.filter((s) => s !== ownExample(r))
  if (offer)
    return (
      <Button testId={ids.lookup.detail} edge="start" icon="ask" onClick={ask} sx={{ justifySelf: 'start' }}>
        {t('explain:detail')}
      </Button>
    )
  if (!senses.length && !asking && !trouble) return null
  const told = senses.some((s) => s.meaning)
  return (
    <Part title={!asking && senses.length && !told ? t('section.examples') : t('section.senses')}>
      <Ruled>
        {senses.map((s) => (
          <li key={s.text} data-testid={ids.lookup.sense}>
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
            <Quote playId={ids.lookup.sensePlay} clip={{ text: s.text, lang: r.lang }} parts={[{ text: s.text }]} translation={s.translation} />
          </li>
        ))}
        {asking && !told && (
          <li>
            <Asking slow={slow} what={r.kind === 'word' ? 'askingWord' : 'askingAnswer'} />
            <SkeletonLines widths={[34, 88, 61]} />
          </li>
        )}
        {trouble && !asking && (
          <li data-testid={ids.explain.trouble} data-id={trouble}>
            <p>{t(`explain:trouble.${trouble}`)}</p>
            <TroubleButtons trouble={trouble} onRetry={ask} />
          </li>
        )}
      </Ruled>
    </Part>
  )
}
const Go = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 44,
  maxWidth: 'calc(100% + 8px)',
  margin: '2px 0 -10px -8px',
  padding: '0 8px',
  borderRadius: radius.row,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  '& > [lang]': ellipsis,
  '& > small': { flex: 'none', font: 'inherit' },
})
const MOST = 5
/** 同一个词在书里别的地方 */
function Elsewhere({ r }: { r: ResultView }) {
  const { t } = useTranslation(['lookup', 'common'])
  const go = useGo()
  const { list: far, incomplete, retry } = useFarPlaces(r.lang, r.kind === 'word' ? r.query : null)
  if (!r.occurrences.length) return null
  const near = r.occurrences.slice(1).flatMap(({ place: { book, index }, line, meaning }) => {
    const s = book.sentences[index]
    return s ? [{ id: s.id, book, index, line, meaning: meaning === r.meaning ? '' : meaning, translation: book.record.explainLang === nativeOf(r) ? s.translation : '', clip: clipOf(book, index) }] : []
  })
  const list = [...near, ...far.map(({ book, index, id, text }) => ({ id, book, index, line: markText(text, r.query), meaning: '', translation: '', clip: clipOf(book, index, text) }))].slice(0, MOST)
  if (!list.length) return incomplete ? <Incomplete retry={retry} /> : null
  return (
    <Part title={t('section.elsewhere')} hint={t('section.places', { count: r.total + far.length - 1 })}>
      <Ruled>
        {list.map(({ id, book, index, line, meaning, translation, clip }) => (
          <li key={`${book.id}/${id}`} data-testid={ids.lookup.place} data-id={`${book.id}/${id}`}>
            {meaning && <h3>{meaning}</h3>}
            <Quote playId={ids.lookup.placePlay} clip={clip} parts={line} translation={translation} />
            <Go data-testid={ids.lookup.placeOpen} data-id={`${book.id}/${id}`} aria-label={t('action.goTo', { title: book.title, n: index + 1 })} onClick={() => go(paths.read(book.id), { state: { sentenceId: id } })}>
              <Seal face={faceOf(book)} size={24} />
              <BookText lang={book.lang}>{book.title}</BookText>
              <small>{t('common:sentenceNumber', { n: index + 1 })}</small>
              <Icon name="chevronRight" size={18} />
            </Go>
          </li>
        ))}
      </Ruled>
      {incomplete && <Incomplete retry={retry} />}
    </Part>
  )
}

function SentencePage({ whole }: { whole: Whole }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { r, asking, slow, trouble, offer, ask } = whole
  const { source, toBook } = useResultMenu(r)
  return (
    <SentenceCard>
      <Place r={r} bare />
      <span className="sound">
        <SpeakButton testId={ids.lookup.speak} clip={source ? clipOf(source.place.book, source.place.index, r.query) : { text: r.query, lang: r.lang }} sentence />
      </span>
      <BookText as={r.parts.length ? Hidden : 'h1'} lang={r.lang} data-testid={ids.lookup.query}>
        {r.query}
      </BookText>
      {r.parts.length > 0 && <PartGlosses parts={r.parts} lang={r.lang} live fromBook={!!r.place} asking={asking} />}
      <PartDetail r={r} />
      <div className="translation" data-testid={ids.lookup.meaning} data-state={whole.meaning}>
        {r.meaning || (asking ? <Asking slow={slow} /> : trouble ? <span data-testid={ids.explain.trouble}>{t(`explain:trouble.${trouble}`)}</span> : t('noTranslation'))}
        {trouble && <TroubleButtons trouble={trouble} onRetry={ask} />}
      </div>
      {(offer || source) && (
        <Where>
          {offer && (
            <Button testId={ids.lookup.detail} edge="start" icon="ask" onClick={ask}>
              {t('explain:askSentence')}
            </Button>
          )}
          {source && (
            <Button testId={ids.lookup.toBook} edge="end" iconEnd="chevronRight" onClick={toBook}>
              {t('action.toBook')}
            </Button>
          )}
        </Where>
      )}
    </SentenceCard>
  )
}

/** 收藏的一条打开以后。先是它自己和当时那句话，再是自己的笔记，然后是存着的解释。要问 AI 的都要自己点 */
function Result({ whole }: { whole: Whole }) {
  const { t } = useTranslation('favorites')
  const { r } = whole
  const saved = useIsSaved(r.draft.id)
  const conflict = useData((s) => !!s.records.notes.get(r.draft.id)?.others?.length)
  const full = r.kind === 'sentence' || r.kind === 'image'
  const notes = saved && (
    <Part title={t('note.title')}>
      <NoteAndTags key={r.draft.id} draft={r.draft} rows={1} />
    </Part>
  )
  return (
    <Stack data-testid={ids.lookup.result} data-id={r.query} data-kind={r.kind} data-state={whole.asking ? 'waiting' : 'done'}>
      {conflict && notes}
      {r.kind === 'image' ? <ResultHeader whole={whole} /> : full ? <SentencePage whole={whole} /> : <WordPage whole={whole} />}
      {whole.meaning === 'none' && r.query && <OtherLanguages query={r.query} native={nativeOf(r)} />}
      {!conflict && notes}
      <TwoColumns
        main={
          <>
            <Parts r={r} />
            {!full && <Senses whole={whole} />}
            <Elsewhere r={r} />
            <Surroundings r={r} />
            {full && <GrammarSection r={r} />}
          </>
        }
        aside={
          <>
            {!full && <GrammarSection r={r} />}
            {full && <Explanation r={r} />}
            <Related r={r} />
            <FollowUps r={r} quiet />
          </>
        }
      />
    </Stack>
  )
}
const Stack = styled('div')({ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 28, '& > *': { marginTop: 0 } })

const plain = { asking: false, slow: false, trouble: null, offer: false, ask: () => undefined }
/** 从一句里再点进一个词：已经有意思可看，没接上 AI 就不提 */
function Entry({ r }: { r: ResultView }) {
  const whole = useCard(r)
  return <Result whole={whole.trouble === 'key' && whole.r.meaning ? { ...whole, trouble: null } : whole} />
}
/** 书里的一句。只是翻看，点了才问；没接上 AI 时不提 */
function BookSentence({ r, book, s }: { r: ResultView; book: Book; s: Sentence }) {
  const [wanted, setWanted] = useState(useLookup((state) => state.asked))
  const auto = useAutoAsk(
    useLookup((state) => state.turn),
    book,
  )
  const ex = useExplain(book, s, !auto ? 'paused' : wanted ? 'look' : 'still')
  const connected = useConnected()
  const now = withSentence(r, ex.s)
  const trouble = ex.trouble === 'key' && !wanted ? null : ex.trouble
  return <Result whole={{ r: now, asking: ex.asking, slow: ex.slow, trouble, offer: (!wanted || !auto) && !now.meaning && !trouble && !ex.asking && connected === true, ask: () => (wanted || !auto ? ex.retry() : setWanted(true)), meaning: now.meaning ? 'here' : ex.asking ? 'waiting' : 'none' }} />
}
export function SavedResult({ r }: { r: ResultView }) {
  const s = r.kind === 'sentence' ? r.place?.book.sentences[r.place.index] : undefined
  if (r.place && s) return <BookSentence r={r} book={r.place.book} s={s} />
  if (r.kind === 'sentence' || r.kind === 'image') return <Result whole={{ ...plain, r, meaning: r.meaning ? 'here' : 'none' }} />
  return <Entry r={r} />
}
