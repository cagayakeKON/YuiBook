import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, grammarIn, markText, nativeOf, type ResultView, relatedRef, stripLengths, useData } from '../../data/index.ts'
import { termsOf } from '../../i18n/terms.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, IndexList, IndexRow, Marked, type MarkedText, Pressable, Seal, SkeletonLines, Strip, Term, TermRow } from '../../ui/index.ts'
import { Asking, TroubleButtons } from '../explain/index.ts'
import { Incomplete, useFarPlaces } from '../finding/index.ts'
import { InlineText } from '../inline/index.ts'
import { clipOf, playClip } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { Part, Sheet } from './Cards.tsx'
import { PartDetail, PartGlosses } from './PartGlosses.tsx'
import { useOpenResult } from './useOpenResult.ts'
import type { Whole } from './useWhole.ts'

const Entry = styled('div')(({ theme }) => ({
  position: 'relative',
  '& + &': { borderTop: `1px solid ${role('outline-variant')}`, paddingTop: 28 },
  // 原文一行最多四十来个字
  '& > :is(q,p)': { maxWidth: '40em' },
  '& > q': { display: 'block', fontSize: typeSize.titleSmall, lineHeight: 2, fontWeight: 500, lineBreak: 'strict', textAlign: 'justify', '&[data-loose]': { lineHeight: 1.75, textAlign: 'left' } },
  '& > q > span': { color: role('on-surface-variant'), opacity: 0.8 },
  '& mark': { background: role('primary-container'), borderRadius: corner.joint, boxShadow: `0 0 0 3px ${role('primary-container')}` },
  '& > p': { fontSize: typeSize.body, lineHeight: '28px', marginTop: 8, color: role('on-surface-variant') },
  // 例句：意思在上，右上角能听
  '& > h3': { fontSize: typeSize.body, lineHeight: '26px', fontWeight: 500, marginBottom: 4, '& > span': { marginLeft: 8, verticalAlign: 1 } },
  '&[data-sense]': { paddingRight: 52, '& > p': { marginTop: 2 }, '& > button': { position: 'absolute', right: 0, top: 0 }, '& + & > button': { top: 28 } },
  [theme.containerQueries('page').up(620)]: { '& > q': { fontSize: typeSize.title } },
}))
const Place = styled('div')({ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 })
const PlaceLink = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 44,
  fontSize: typeSize.bodySmall,
  lineHeight: '22px',
  fontWeight: 500,
  padding: '0 8px 0 4px',
  marginRight: 'auto',
  '& > [lang]': { fontWeight: 600, marginRight: 14 },
  '& > svg': { color: role('on-surface-variant') },
})

/** 一句话和它前后的几句。前后的淡一点 */
function InContext({ book, index, line, around }: { book: Book; index: number; line: MarkedText[]; around: number }) {
  const { space } = book.lang
  const near = (from: number, to: number) => book.sentences.slice(Math.max(0, from), Math.max(0, to)).filter((s) => s !== undefined)
  return (
    <BookText as="q" lang={book.lang} data-loose={book.lang.justify ? undefined : ''}>
      {near(index - around, index).map((s) => (
        <span key={s.id}>
          <InlineText place={{ book, index: s.index }} text={s.text} />
          {space}
        </span>
      ))}
      <InlineText place={{ book, index }} parts={line} />
      {space}
      {near(index + 1, index + 1 + around).map((s) => (
        <span key={s.id}>
          <InlineText place={{ book, index: s.index }} text={s.text} />
          {space}
        </span>
      ))}
    </BookText>
  )
}
const Where = styled(Strip)({ marginTop: 20 })

const MOST = 6
/** 书里出现过的地方，带着前后文 */
export function Sources({ r }: { r: ResultView }) {
  const { t } = useTranslation(['lookup', 'common'])
  const go = useGo()
  const { list: far, incomplete, retry } = useFarPlaces(r.lang, r.kind === 'word' ? r.query : null)
  if (!r.occurrences.length) return incomplete ? <Incomplete retry={retry} /> : null
  const total = r.total + far.length
  // 每一处的意思都和最上面写的一样时，不再重复
  const varied = r.kind === 'word' && r.occurrences.some((o) => o.meaning && o.meaning !== r.meaning)
  return (
    <Part title={t('section.source')} hint={total > 1 ? t('section.places', { count: total }) : undefined}>
      <Sheet>
        {incomplete && <Incomplete retry={retry} />}
        {r.occurrences.map(({ place: { book, index }, line, meaning }) => {
          const s = book.sentences[index]
          if (!s) return null
          const id = `${book.id}/${s.id}`
          return (
            <Entry key={id} data-testid={ids.lookup.place} data-id={id}>
              {meaning && varied && <h3>{meaning}</h3>}
              <InContext book={book} index={index} line={line} around={r.ref.type === 'favorite' ? 0 : 1} />
              {book.record.explainLang === nativeOf(r) && s.translation && (
                <p>
                  <InlineText place={{ book, index }} translated text={s.translation} />
                </p>
              )}
              <Where look="places" lengths={stripLengths(book)} at={-1} marks={new Set([index])} />
              <Place>
                <Seal face={faceOf(book)} />
                <PlaceLink data-testid={ids.lookup.placeOpen} data-id={id} aria-label={t('action.goTo', { title: book.title, n: index + 1 })} onClick={() => go(paths.read(book.id), { state: { sentenceId: s.id } })}>
                  <BookText lang={book.lang}>{book.title}</BookText>
                  {t('common:sentenceNumber', { n: index + 1 })}
                  <Icon name="chevronRight" size={18} />
                </PlaceLink>
                <IconButton testId={ids.lookup.placePlay} data-id={id} icon="play" tone="tonal" label={t('action.listen')} onClick={() => playClip(clipOf(book, index))} />
              </Place>
            </Entry>
          )
        })}
        {far.slice(0, MOST - r.occurrences.length).map(({ book, index, id, text }) => (
          <Entry key={`${book.id}/${id}`} data-testid={ids.lookup.place} data-id={`${book.id}/${id}`}>
            <BookText as="q" lang={book.lang} data-loose={book.lang.justify ? undefined : ''}>
              <Marked parts={markText(text, r.query)} />
            </BookText>
            <Where look="places" lengths={stripLengths(book)} at={-1} marks={new Set([index])} />
            <Place>
              <Seal face={faceOf(book)} />
              <PlaceLink data-testid={ids.lookup.placeOpen} data-id={`${book.id}/${id}`} aria-label={t('action.goTo', { title: book.title, n: index + 1 })} onClick={() => go(paths.read(book.id), { state: { sentenceId: id } })}>
                <BookText lang={book.lang}>{book.title}</BookText>
                {t('common:sentenceNumber', { n: index + 1 })}
                <Icon name="chevronRight" size={18} />
              </PlaceLink>
              <IconButton testId={ids.lookup.placePlay} data-id={`${book.id}/${id}`} icon="play" tone="tonal" label={t('action.listen')} onClick={() => playClip(clipOf(book, index, text))} />
            </Place>
          </Entry>
        ))}
      </Sheet>
    </Part>
  )
}
const Lines = styled(SkeletonLines)({ '& + &': { marginTop: 4 } })
/** 各种意思，各配一个例句。正在查时先说一声，写出来一条放一条 */
export function Senses({ whole }: { whole: Whole }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { r, asking, slow, trouble, offer, ask } = whole
  const lang = language(r.lang)
  const terms = termsOf(r.lang, nativeOf(r))
  if (offer)
    return (
      <Part title={t('section.senses')}>
        <Sheet>
          <div>
            <Text>{t('explain:offer')}</Text>
            <Button testId={ids.lookup.detail} variant="tonal" icon="spark" onClick={ask} sx={{ mt: 1.5 }}>
              {t('explain:detail')}
            </Button>
          </div>
        </Sheet>
      </Part>
    )
  if (!r.senses.length && !asking && !trouble) return null
  return (
    <Part title={!asking && r.senses.length && !r.senses.some((s) => s.meaning) ? t('section.examples') : t('section.senses')}>
      <Sheet>
        {r.senses.map((s) => (
          <Entry key={s.text} data-sense="" data-testid={ids.lookup.sense}>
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
            <BookText as="q" lang={lang} data-loose={lang.justify ? undefined : ''}>
              {s.text}
            </BookText>
            {s.translation && <p>{s.translation}</p>}
            <IconButton testId={ids.lookup.sensePlay} icon="play" tone="tonal" label={t('action.listen')} onClick={() => playClip({ text: s.text, lang: r.lang })} />
          </Entry>
        ))}
        {asking && !r.senses.some((s) => s.meaning) && (
          <>
            <Asking slow={slow} what={r.kind === 'word' ? 'askingWord' : 'askingAnswer'} />
            <Lines widths={[34, 88, 61]} />
            <Lines widths={[28, 79, 54]} />
          </>
        )}
        {trouble && !asking && (
          <div data-testid={ids.explain.trouble} data-id={trouble}>
            <p>{trouble === 'key' ? t('explain:more') : t(`explain:trouble.${trouble}`)}</p>
            <TroubleButtons trouble={trouble} onRetry={ask} />
          </div>
        )}
      </Sheet>
    </Part>
  )
}
/** 短语拆开看，图片里的字逐词看 */
export function Parts({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  if (r.kind === 'sentence' || r.parts.length < 2) return null
  const image = r.kind === 'image'
  return (
    <Part title={image ? t('section.words') : t('section.parts')} hint={image ? t('section.wordsHint') : undefined}>
      <Sheet data-large={image ? undefined : ''}>
        <PartGlosses parts={r.parts} lang={r.lang} />
        <PartDetail r={r} />
      </Sheet>
    </Part>
  )
}
/** 书里的一句：前后各两句 */
export function Surroundings({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const { place } = r
  if (r.kind !== 'sentence' || !place || place.book.sentences.length < 2) return null
  return (
    <Part title={t('section.context')}>
      <Sheet>
        <Entry>
          <InContext book={place.book} index={place.index} line={[{ text: r.query }]} around={2} />
          <Where look="places" lengths={stripLengths(place.book)} at={-1} marks={new Set([place.index])} />
        </Entry>
      </Sheet>
    </Part>
  )
}

const GrammarList = styled('ul')({
  '& > li': { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '16px 0', borderTop: `1px solid ${role('outline-variant')}` },
  '& > li:last-of-type': { borderBottom: `1px solid ${role('outline-variant')}` },
  '& > li > div': { flex: 1 },
  '& b': { fontSize: typeSize.subtitleLarge, lineHeight: '28px', fontWeight: 600, marginRight: 12 },
  '& p': { fontSize: typeSize.bodySmall, lineHeight: '26px', color: role('on-surface-variant'), marginTop: 4 },
  '& > li > button': { margin: '-8px -10px 0 0' },
})
export function GrammarSection({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  if (!r.grammar.length) return null
  return (
    <Part title={t('section.grammar')}>
      <GrammarList>
        {r.grammar.map((g) => (
          <li key={g.title} data-testid={ids.lookup.grammar} data-id={g.title}>
            <div>
              <BookText as="b" lang={r.lang}>
                {g.title}
              </BookText>
              <span>{g.meaning}</span>
              {g.detail && <p>{g.detail}</p>}
            </div>
            <SaveButton draft={grammarIn(r, g)} testId={ids.lookup.grammarSave} size="medium" label={t('action.favoriteGrammar')} />
          </li>
        ))}
      </GrammarList>
    </Part>
  )
}
const Text = styled('p')({ fontSize: typeSize.body, lineHeight: '29px', textWrap: 'pretty', '& + &': { color: role('on-surface-variant'), marginTop: 8 } })
export function Explanation({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  if (!r.note) return null
  const title = r.kind === 'image' ? t('section.picture') : r.kind === 'sentence' ? t('section.structure') : r.kind === 'grammar' ? t('section.usage') : t('section.note')
  return (
    <Part title={title}>
      {r.note.split('\n').map((x) => (
        <Text key={x}>{x}</Text>
      ))}
    </Part>
  )
}
const RelatedList = styled(IndexList)({ borderBlock: `1px solid ${role('outline-variant')}` })
export function Related({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const state = useData((s) => s)
  const open = useOpenResult()
  if (!r.related.length) return null
  return (
    <Part title={t('section.related')}>
      <RelatedList>
        {r.related.map((n) => (
          <li key={n.text}>
            <IndexRow look="related" data-testid={ids.lookup.related} data-id={n.text} onClick={() => open(relatedRef(state, r, n))}>
              <BookText as="b" lang={r.lang}>
                {n.text}
              </BookText>
              <BookText as="small" lang={r.lang}>
                {n.reading !== n.text ? n.reading : ''}
              </BookText>
              <span>{n.meaning}</span>
            </IndexRow>
          </li>
        ))}
      </RelatedList>
    </Part>
  )
}
