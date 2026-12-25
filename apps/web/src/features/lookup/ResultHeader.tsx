import { styled, type Theme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { language, NATIVE } from '@yuibook/languages'
import type { Word } from '@yuibook/shared'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { faceOf, favoritePlace, forgetLookup, lookupId, type ResultView, run, spotsOf, useData } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { ActionMenu, Bone, BookText, Button, Dialog, IconButton, Pressable, Ruby, Seal, toast, useMenu } from '../../ui/index.ts'
import { Asking, TroubleButtons } from '../explain/index.ts'
import { clipOf, player, SpeakButton } from '../player/index.ts'
import { useIsSaved, useToggleSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordSpot, WordTags } from '../word/index.ts'
import { Actions, HeroCard, Label, lengthStyle, Meaning, OwnPicture, Picture, PictureCard, SentenceCard } from './Cards.tsx'
import { PartDetail, PartGlosses } from './PartGlosses.tsx'
import { lookup } from './store.ts'
import { usePicture } from './usePicture.ts'
import { useRedoResult, type Whole } from './useWhole.ts'

/** 从书里点进来的词，在那一句里的每一处 */
const wordsHere = (r: ResultView): Word[] => (r.here && r.place ? (r.place.book.sentences[r.place.index]?.words.filter((w) => w.lemma === r.query && (!r.reading || !w.lemmaReading || w.lemmaReading === r.reading)) ?? []) : [])

/** 收藏、朗读、回到书里，其余的收在“更多”里 */
function ResultActions({ r, writing = false }: { r: ResultView; writing?: boolean }) {
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const go = useGo()
  const menu = useMenu()
  // 手机上一行放不下，“回到书里”收进“更多”
  const narrow = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'), { noSsr: true })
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
  return (
    <Actions>
      <Button testId={ids.lookup.save} variant="accent" size="large" icon="bookmark" disabled={writing} pressed={saved} onClick={() => toggle(r.draft)}>
        {saved ? t('common:action.saved') : t('common:action.favorite')}
      </Button>
      {r.kind === 'word' ? (
        <SpeakWord large testId={ids.lookup.speak} lang={r.lang} word={{ lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }} unusual={r.unusual} />
      ) : (
        <SpeakButton large testId={ids.lookup.speak} clip={place && r.kind === 'sentence' ? clipOf(place.book, place.index) : { text: r.query, lang: r.lang, reading: r.reading }} />
      )}
      {place && sentence && !narrow && (
        <Button className="to-book" testId={ids.lookup.toBook} variant="tonal" size="large" icon="book" onClick={toBook}>
          {t('action.toBook')}
        </Button>
      )}
      <IconButton className="more" testId={ids.lookup.more} icon="more" size="large" disabled={writing} label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
      <ActionMenu
        control={menu}
        label={t('common:action.more')}
        groups={[
          [
            narrow && place && sentence && { testId: ids.lookup.menuToBook, icon: 'book', label: t('action.toBook'), onSelect: () => void toBook() },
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
    </Actions>
  )
}

const Reading = styled('p')({ fontSize: typeSize.subtitle, lineHeight: '28px', opacity: 0.9 })
/** 书里写成的样子，和大字、意思都隔开 */
const Spots = styled('div')({ margin: '10px 0 18px' })
const Where = styled('small')({ display: 'block', fontSize: typeSize.caption, lineHeight: '20px', opacity: 0.8 })
function WordHeader({ whole, writing }: { whole: Whole; writing: boolean }) {
  const { r, meaning } = whole
  const { t } = useTranslation(['lookup', 'common'])
  const lang = language(r.lang)
  const known = r.kind === 'word' && (r.pos !== 'X' || !!r.type)
  const native = r.explainLang ?? NATIVE
  const s = r.place?.book.sentences[r.place.index]
  const spots = r.kind === 'word' && s ? spotsOf(s, wordsHere(r)) : []
  const facts = useWordFacts(r.lang, { lemma: r.query, reading: r.reading, pos: r.pos, type: r.type })
  const reading = r.reading || (known && facts.reading) || ''
  // 短语拆开了的，读音标在每个词自己的上面
  const joined = !r.parts.length || !lang.readingAbove
  return (
    <HeroCard data-hero="" side={r.place ? 'seal' : 'none'}>
      <div>
        <Label>{known ? <WordTags lang={r.lang} native={native} word={{ lemma: r.query, reading: r.reading, pos: r.pos, type: r.type }} /> : t(`common:kind.${r.kind}`)}</Label>
        <BookText as="h1" lang={lang} data-testid={ids.lookup.query} data-tight={lang.readingAbove ? undefined : ''} style={lengthStyle(lang.width(r.query))}>
          {joined ? <Ruby text={r.query} reading={reading} lang={lang} /> : r.parts.map((p) => <Ruby key={p.n} text={p.text} reading={p.reading} lang={lang} />)}
        </BookText>
        {reading && !lang.readingAbove && (
          <Reading lang={lang.code} data-reading="">
            {reading}
          </Reading>
        )}
        {spots.length > 0 && (
          <Spots>
            {spots.map((spot) => (
              <WordSpot key={spot.word.at[0]} spot={spot} lang={lang} native={native} />
            ))}
          </Spots>
        )}
        <Meaning data-testid={ids.lookup.meaning} data-state={meaning}>
          {r.here && r.meaning && <Where>{t('here')}</Where>}
          {meaning === 'here' ? r.meaning : meaning === 'waiting' ? <Bone width={7} /> : t('unknown')}
        </Meaning>
        <ResultActions r={r} writing={writing} />
      </div>
      {r.place && <Seal face={faceOf(r.place.book)} size="100%" reach={1.55} />}
    </HeroCard>
  )
}
function SentenceHeader({ whole, writing }: { whole: Whole; writing: boolean }) {
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const { r, asking, slow, trouble, offer, ask } = whole
  const { place } = r
  return (
    <SentenceCard>
      <Label>
        {place ? (
          <>
            <Seal face={faceOf(place.book)} size={32} />
            <BookText lang={place.book.lang}>{place.book.title}</BookText>
            {t('common:sentenceNumber', { n: place.index + 1 })}
          </>
        ) : (
          t('common:kind.sentence')
        )}
      </Label>
      <BookText as={r.parts.length ? Hidden : 'h1'} lang={r.lang} data-testid={ids.lookup.query}>
        {r.query}
      </BookText>
      {r.parts.length > 0 && <PartGlosses parts={r.parts} lang={r.lang} live fromBook={!!place} asking={asking} />}
      <PartDetail r={r} />
      <Meaning as="div" data-testid={ids.lookup.meaning} data-state={whole.meaning}>
        {r.meaning || (asking ? <Asking slow={slow} /> : trouble ? <span data-testid={ids.explain.trouble}>{t(`explain:trouble.${trouble}`)}</span> : t('noTranslation'))}
        {trouble && <TroubleButtons trouble={trouble} onRetry={ask} />}
        {offer && (
          <Button testId={ids.lookup.detail} variant="tonal" icon="spark" onClick={ask} sx={{ display: 'flex', mt: 1.5 }}>
            {t('explain:askSentence')}
          </Button>
        )}
      </Meaning>
      <ResultActions r={r} writing={writing} />
    </SentenceCard>
  )
}
const Hidden = styled('h1')(visuallyHidden)

const Lines = styled('ul')({ margin: '0 -12px' })
/** 图上的一行字和它的意思。一行放不下时，意思另起一行，两边都不挤 */
const Line = styled(Pressable)({
  width: '100%',
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: '0 16px',
  alignItems: 'center',
  minHeight: 48,
  padding: '4px 12px',
  borderRadius: radius.row,
  '& > b': { fontWeight: 600, fontSize: typeSize.subtitle, lineHeight: '28px' },
  '& > span:last-of-type': { fontSize: typeSize.bodySmall, color: role('on-surface-variant') },
  '&[data-on]': { backgroundColor: role('secondary-container') },
})
function PictureHeader({ r, writing }: { r: ResultView; writing: boolean }) {
  const { t } = useTranslation(['lookup', 'common'])
  const [large, setLarge] = useState(false)
  const [line, setLine] = useState<number | null>(null)
  const { src, own } = usePicture(r.image)
  const inside = (
    <>
      <img src={src ?? ''} alt={own ? t('image.yours') : t('image.notice')} />
      {r.lines.map(({ box, text }, n) => box && <u key={text} data-on={line === n || undefined} style={{ left: `${box[0]}%`, top: `${box[1]}%`, width: `${box[2]}%`, height: `${box[3]}%` }} onPointerEnter={() => setLine(n)} onPointerLeave={() => setLine(null)} />)}
    </>
  )
  return (
    <PictureCard>
      <Hidden>{t('common:kind.image')}</Hidden>
      <Picture data-own="">
        {src ? (
          <>
            <OwnPicture>{inside}</OwnPicture>
            <Button testId={ids.lookup.zoom} variant="tonal" sx={{ position: 'absolute', bottom: 6, right: 8 }} onClick={() => setLarge(true)}>
              {t('image.zoom')}
            </Button>
            <Dialog open={large} testId={ids.lookup.enlarged} size="wide" title={t('image.zoom')} onClose={() => setLarge(false)} closeId={ids.lookup.zoomClose}>
              <img src={src} alt={own ? t('image.yours') : t('image.notice')} style={{ width: '100%', height: 'auto' }} />
            </Dialog>
          </>
        ) : (
          src === null && <p className="gone">{t('image.gone')}</p>
        )}
      </Picture>
      <div style={{ '--meaning-gap': 0 } as React.CSSProperties}>
        <Meaning data-testid={ids.lookup.meaning}>{r.meaning}</Meaning>
        <ResultActions r={r} writing={writing} />
        <Lines>
          {r.lines.map(({ text, meaning }, n) => (
            <li key={text}>
              <Line data-testid={ids.lookup.line} data-id={n} data-on={line === n || undefined} onPointerEnter={() => setLine(n)} onPointerLeave={() => setLine(null)} onFocus={() => setLine(n)} onBlur={() => setLine(null)} onClick={() => player.playClips([{ text, lang: r.lang }])}>
                <BookText as="b" lang={r.lang}>
                  {text}
                </BookText>
                <span>{meaning}</span>
              </Line>
            </li>
          ))}
        </Lines>
      </div>
    </PictureCard>
  )
}

/** 四种内容各有自己的样子，看一眼就知道查的是什么。writing 是还在写，先不能收藏 */
export function ResultHeader({ whole, writing = false }: { whole: Whole; writing?: boolean }) {
  if (whole.r.kind === 'image') return <PictureHeader r={whole.r} writing={writing} />
  if (whole.r.kind === 'sentence') return <SentenceHeader whole={whole} writing={writing} />
  return <WordHeader whole={whole} writing={writing} />
}
