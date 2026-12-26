import { styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type FavoriteDraft, phraseDraft, phraseOf, type Sentence } from '../../data/index.ts'
import { useWordTables } from '../../engine/text/facts.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { visuallyHidden } from '../../theme/index.ts'
import { BookText, Icon, IconButton, ShortTerm } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { SaveButton, useIsSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordForm, WordTags } from '../word/index.ts'
import { type Listed, listed } from './listed.ts'
import { canSave, ParticleName, placeOf, useOpenWord, useWord, WordMeaning } from './parts.tsx'
import { reader } from './store.ts'

/**
 * 词表几种排法共用的：列哪些词、选中哪一个、每一格的朗读、收藏和查询。
 * 怎么排在 SideVocabulary（右边一栏，一栏或两栏）和 SplitVocabulary（上下分开）里，各写各的。
 */
export interface VocabularyProps {
  book: Book
  ex: Explaining
  /** 选中的词是第几个；选中的是词组时，它从第几个字开始 */
  word: number | null
  phrase: number | null
}
type Phrase = NonNullable<Sentence['phrases']>[number]
export type Entry = { key: string; item: Listed; phrase?: undefined } | { key: string; item?: undefined; phrase: Phrase }

export function useEntries({ book, ex, word }: Omit<VocabularyProps, 'phrase'>): { entries: Entry[]; particles: Listed[] } {
  const { s } = ex
  useWordTables((x) => x[book.lang.code])
  return useMemo(() => {
    const { main, particles } = listed(s, word)
    const entries = main.flatMap((item, i): Entry[] => {
      // 拆开看意思就不对的几个词，合起来写一格，放在它的几个词前面
      const phrase = phraseOf(s, item.word)
      const before = main[i - 1]
      const first = phrase && (!before || phraseOf(s, before.word) !== phrase)
      return [...(first ? [{ key: `phrase-${phrase.at[0]}`, phrase }] : []), { key: `word-${item.word.at[0]}`, item }]
    })
    return { entries, particles }
  }, [s, word])
}

const Hidden = styled('span')(visuallyHidden)
interface SlotProps {
  on: boolean
  draft: FavoriteDraft
  /** 能收藏的才有书签，能查的才有问号 */
  save: boolean
  lookUp?: { lemma: string; open(): void } | undefined
}
/** 选中以后的两个按钮：查询、收藏。位置一直留着，出现时别的东西不动 */
function Acts({ on, draft, save, lookUp }: SlotProps) {
  const { t } = useTranslation(['reader', 'explain'])
  if (!on) return null
  return (
    <span className="acts">
      {lookUp && (
        <IconButton
          testId={ids.reader.wordLink}
          data-id={lookUp.lemma}
          icon="ask"
          size="medium"
          iconSize={ICON}
          label={t('explain:lookUp')}
          onClick={(e) => {
            // Safari 里点按钮不会得到焦点。先放上去，关掉查询以后才回得到这里
            e.currentTarget.focus({ preventScroll: true })
            lookUp.open()
          }}
        />
      )}
      {save && <SaveButton draft={draft} testId={ids.reader.save} size="medium" iconSize={ICON} label={t('favoriteWord')} />}
    </span>
  )
}
/** 没选中、但是收藏过的 */
function Kept({ on, draft }: Pick<SlotProps, 'on' | 'draft'>) {
  const { t } = useTranslation()
  const saved = useIsSaved(draft.id)
  if (on || !saved) return null
  return (
    <>
      <Hidden>{t('action.saved')}</Hidden>
      <Icon className="kept" name="bookmark" size={KEPT} filled />
    </>
  )
}

/** 一格里要写的几样。怎么摆由几种排法各自决定 */
export interface CellParts {
  /** 放在最外面那一层上的 */
  root: Record<string, unknown>
  /** 选中的按钮上的 */
  pick: { 'aria-pressed': boolean; onClick(): void }
  reading: ReactNode
  lemma: ReactNode
  tags: ReactNode
  /** 书里写成的别的样子和它的变形 */
  forms: ReactNode
  /** 词典读音、用法这些不常有的 */
  notes: ReactNode
  meaning: ReactNode
  kept: ReactNode
  sound: ReactNode
  acts: ReactNode
}
interface CellProps {
  book: Book
  ex: Explaining
  render(parts: CellParts): ReactNode
}
/** 几个按钮的图标，和收藏过的记号 */
const ICON = 19
const SPEAKER = 18
const KEPT = 18

export function WordCell({ book, ex, item, testId = ids.reader.wordItem, name, render }: CellProps & { item: Listed; testId?: string /** 助词连着它前后的词一起写 */; name?: ReactNode }) {
  const { t } = useTranslation('reader')
  const { word, text, on, spots } = item
  const { lang } = book
  const { s } = ex
  const native = book.record.explainLang
  const { draft, meaning } = useWord(book, s, word)
  const open = useOpenWord(book, s, word)
  const { lemma, lemmaReading, pos, type, dictionaryReading, note } = word
  const facts = useWordFacts(lang.code, { lemma, reading: lemmaReading, pos, type })
  // 音标只有书里那个写法的。写法和原形一样时，也就是原形的；不一样时查词表
  const known = lemmaReading ?? (!lang.readingAbove && !spots.length ? word.reading : undefined) ?? facts.reading ?? ''
  const small = isFunctionWord(word)
  const save = canSave(word)
  const tagged = { lemma, reading: lemmaReading, pos, type }
  const notes = [...(dictionaryReading ? [t('dictionaryReading', { reading: dictionaryReading })] : []), ...(note ? [note] : [])]
  return render({
    root: { 'data-testid': testId, 'data-id': text, 'data-at': word.at[0], 'data-class': small ? undefined : wordClass(word), 'data-below': lang.readingAbove ? undefined : '', 'data-on': on || undefined },
    pick: { 'aria-pressed': on, onClick: () => reader.pick(on ? null : s.words.findIndex((w) => w.at[0] === word.at[0])) },
    reading: known !== lemma && known && (
      <BookText className="reading" lang={lang} data-reading="">
        {known}
      </BookText>
    ),
    lemma: (
      <BookText as="b" className="lemma" lang={lang}>
        {name ?? (small ? text : lemma)}
      </BookText>
    ),
    tags: <WordTags lang={lang.code} native={native} word={tagged} />,
    forms:
      !small &&
      spots.length > 0 &&
      spots.map((spot) => (
        <span key={spot.word.at[0]} className="form">
          <WordForm spot={spot} lang={lang} native={native} />
        </span>
      )),
    notes:
      notes.length > 0 &&
      notes.map((x) => (
        <span key={x} className="form">
          {x}
        </span>
      )),
    meaning: small ? meaning || <ParticleName book={book} word={word} /> : <WordMeaning ex={ex} book={book} word={word} meaning={meaning} />,
    kept: save && <Kept on={on} draft={draft} />,
    sound: (
      <span className="sound">
        <SpeakWord testId={ids.reader.speakWord} lang={lang.code} word={tagged} unusual={!!dictionaryReading} iconSize={SPEAKER} />
      </span>
    ),
    acts: <Acts on={on} draft={draft} save={save} lookUp={{ lemma, open }} />,
  })
}
export function PhraseCell({ book, ex, phrase, on, render }: CellProps & { phrase: Phrase; on: boolean }) {
  const { lang } = book
  const terms = termsOf(lang.code, book.record.explainLang)
  const tagged = { pos: 'X', type: 'phrase' }
  const draft = phraseDraft(placeOf(book, ex.s), phrase)
  return render({
    root: { 'data-testid': ids.explain.phrase, 'data-id': draft.text, 'data-below': lang.readingAbove ? undefined : '', 'data-on': on || undefined },
    pick: { 'aria-pressed': on, onClick: () => (on ? reader.pick(null) : reader.pick(null, phrase.at[0])) },
    reading: null,
    lemma: (
      <BookText as="b" className="lemma" lang={lang}>
        {draft.text}
      </BookText>
    ),
    tags: <ShortTerm testId={ids.word.tags} lang={terms.lang} parts={[{ id: 'word', text: terms.short(tagged) }]} spoken={terms.word(tagged)} />,
    forms: null,
    notes: null,
    meaning: phrase.meaning,
    kept: <Kept on={on} draft={draft} />,
    sound: (
      <span className="sound">
        <SpeakWord testId={ids.reader.speakWord} lang={lang.code} word={{ lemma: draft.text, ...tagged }} iconSize={SPEAKER} />
      </span>
    ),
    acts: <Acts on={on} draft={draft} save />,
  })
}
/** 每一条画成一格，词和词组一样 */
export function Cells({ entries, book, ex, phrase, render }: { entries: Entry[]; phrase: number | null } & Omit<CellProps, 'render'> & { render(parts: CellParts, i: number): ReactNode }) {
  return entries.map((e, i) => {
    const shared = { book, ex, render: (p: CellParts) => render(p, i) }
    return e.item ? <WordCell key={e.key} {...shared} item={e.item} /> : <PhraseCell key={e.key} {...shared} phrase={e.phrase} on={phrase === e.phrase.at[0]} />
  })
}
