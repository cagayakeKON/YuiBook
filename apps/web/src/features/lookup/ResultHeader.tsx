import { styled, type Theme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { language, NATIVE } from '@yuibook/languages'
import type { Word } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { faceOf, favoritePlace, forgetLookup, lookupId, type ResultView, run, spotsOf, useData } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { typeSize } from '../../theme/index.ts'
import { ActionMenu, Bone, BookText, Button, IconButton, Ruby, Seal, toast, useMenu } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { useIsSaved, useToggleSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordSpot, WordTags } from '../word/index.ts'
import { Actions, HeroCard, Label, lengthStyle, Meaning } from './Cards.tsx'
import { StudyFeedback, StudyPanel } from './StudyPanel.tsx'
import { lookup } from './store.ts'
import { useKindChoices, useRedoResult, type Whole } from './useWhole.ts'

/** 从书里点进来的词，在那一句里的每一处 */
const wordsHere = (r: ResultView): Word[] => (r.here && r.place ? (r.place.book.sentences[r.place.index]?.words.filter((w) => w.lemma === r.query && (!r.reading || !w.lemmaReading || w.lemmaReading === r.reading)) ?? []) : [])

/** 收藏、朗读、回到书里，其余的收在“更多”里 */
function ResultActions({ r, writing = false }: { r: ResultView; writing?: boolean }) {
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const go = useGo()
  const menu = useMenu()
  // 手机上一行放不下，“回到书里”收进“更多”
  const narrow = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'), { noSsr: true })
  const saved = useIsSaved(r.draft)
  const redo = useRedoResult(r)
  const choices = useKindChoices(r)
  const toggle = useToggleSaved()
  const history = lookupId(r.lang, r.query, r)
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
        r.kind !== 'image' && r.kind !== 'sentence' && <SpeakButton large testId={ids.lookup.speak} clip={{ text: r.query, lang: r.lang, reading: r.reading }} />
      )}
      {place && sentence && !narrow && r.kind !== 'sentence' && (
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
          choices,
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
export function ResultHeader({ whole, writing = false }: { whole: Whole; writing?: boolean }) {
  if (whole.r.kind === 'image' || whole.r.kind === 'sentence') return <StudyPanel r={whole.r} writing={writing} extra={<StudyFeedback whole={whole} />} actions={<ResultActions r={whole.r} writing={writing} />} />
  return <WordHeader whole={whole} writing={writing} />
}
