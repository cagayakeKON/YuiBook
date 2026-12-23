import { styled } from '@mui/material/styles'
import type { GrammarPoint, Word } from '@yuibook/shared'
import { isFunctionWord } from '@yuibook/shared'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { type Book, grammarDraft, ownMeaning, type Place, type Sentence, sentenceDraft, useData, wordDraft, wordText } from '../../data/index.ts'
import { usePosLabel } from '../../i18n/pos.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { BookText, Button, Field, Pressable } from '../../ui/index.ts'
import { useOpenResult } from '../lookup/index.ts'
import { SaveButton, useNote } from '../saving/index.ts'

/** 一句里要列出来的词：同样的写法只列一次。没有意思的助词不列 */
export function explained(s: Sentence): { main: { word: Word; text: string }[]; particles: { word: Word; text: string }[] } {
  const seen = new Set<string>()
  const all = s.words.map((word) => ({ word, text: wordText(s, word) })).filter(({ text, word }) => (word.meaning || !isFunctionWord(word)) && !seen.has(text) && seen.add(text))
  return { main: all.filter((x) => !isFunctionWord(x.word)), particles: all.filter((x) => isFunctionWord(x.word)) }
}
export const placeOf = (book: Book, s: Sentence): Place => ({ book, index: s.index })

/** 书里的词的收藏内容，和用户自己改过的意思 */
export function useWord(book: Book, s: Sentence, word: Word) {
  const library = useData((x) => x.library)
  const draft = wordDraft(library, placeOf(book, s), word)
  const meaning = useData((x) => ownMeaning(x, draft.id, word.meaning))
  return { draft, meaning }
}

const Link = styled(Pressable)({ display: 'inline', verticalAlign: 'baseline', borderRadius: radius.small, font: 'inherit', color: 'inherit', userSelect: 'text' })
/** 解析里的词，点了去看这个词的全部内容 */
export function WordLink({ book, s, word, text, className }: { book: Book; s: Sentence; word: Word; text: string; className?: string }) {
  const { t } = useTranslation('reader')
  const open = useOpenResult()
  const label = (
    <BookText as="b" lang={book.lang}>
      {text}
    </BookText>
  )
  if (!word.meaning) return <span className={className}>{label}</span>
  return (
    <Link className={className ?? ''} data-testid={ids.reader.wordLink} data-id={word.lemma} title={t('lookUpWord')} onClick={() => open({ type: 'word', lang: book.lang.code, lemma: word.lemma, bookId: book.id, sentenceId: s.id })}>
      {label}
    </Link>
  )
}
/** 词性、原形和补充说明 */
export function WordTags({ book, word, text }: { book: Book; word: Word; text: string }) {
  const { t } = useTranslation(['pos', 'reader'])
  const label = usePosLabel()
  return (
    <small>
      {label(word, book.lang.code)}
      {word.lemma !== text && <Trans t={t} i18nKey="lemma" values={{ lemma: word.lemma }} components={{ word: <span lang={book.lang.code} /> }} />}
      {word.dictionaryReading && (
        <>
          <br />
          {t('reader:dictionaryReading', { reading: word.dictionaryReading })}
        </>
      )}
      {word.note && (
        <>
          <br />
          {word.note}
        </>
      )}
    </small>
  )
}
export const readingOf = (word: Word, text: string): string => (word.reading && word.reading !== text ? word.reading : '')

const Grammar = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) 44px',
  alignItems: 'start',
  '& b': { fontSize: '1.25em', lineHeight: 1.6, fontWeight: 600 },
  '& p': { fontSize: '.95em', color: role('on-surface-variant') },
  '& p:first-of-type': { fontSize: '1em', color: role('on-surface') },
})
export function GrammarCard({ book, s, point }: { book: Book; s: Sentence; point: GrammarPoint }) {
  const { t } = useTranslation('reader')
  return (
    <Grammar data-testid={ids.reader.grammarItem} data-id={point.id}>
      <div>
        <BookText as="b" lang={book.lang}>
          {point.title}
        </BookText>
        <p>{point.meaning}</p>
        {point.detail && <p>{point.detail}</p>}
        {point.example && <p lang={book.lang.code}>{point.example}</p>}
      </div>
      <SaveButton draft={grammarDraft(placeOf(book, s), point)} testId={ids.reader.save} size="medium" label={t('favoriteGrammar')} />
    </Grammar>
  )
}
export function SaveSentence({ book, s }: { book: Book; s: Sentence }) {
  const { t } = useTranslation('reader')
  return <SaveButton draft={sentenceDraft(placeOf(book, s))} testId={ids.reader.save} size="medium" label={t('favoriteSentence')} />
}
/** 还没有译文时，可以自己写上 */
export function Translation({ s, onAdd, children }: { s: Sentence; onAdd(): void; children(text: ReactNode): ReactNode }) {
  const { t } = useTranslation('reader')
  return (
    <>
      {children(s.translation || <Missing>{t('noTranslation')}</Missing>)}
      {!s.translation && (
        <Button testId={ids.reader.addTranslation} variant="tonal" icon="edit" onClick={onAdd} sx={{ alignSelf: 'flex-start', height: 44, m: '6px 0 14px', fontSize: 15 }}>
          {t('addTranslation')}
        </Button>
      )}
    </>
  )
}
const Missing = styled('span')({ color: role('on-surface-variant') })

export function NoteField({ book, s, inputRef }: { book: Book; s: Sentence; inputRef?: React.Ref<HTMLTextAreaElement> }) {
  const { t } = useTranslation('reader')
  const [text, setText] = useNote(sentenceDraft(placeOf(book, s)))
  return <Field testId={ids.reader.note} label={t('note')} hideLabel look="note" multiline minRows={2} value={text} onChange={setText} placeholder={t('notePlaceholder')} {...(inputRef ? { inputRef } : {})} />
}
