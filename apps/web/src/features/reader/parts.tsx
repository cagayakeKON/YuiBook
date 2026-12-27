import { styled } from '@mui/material/styles'
import type { Word } from '@yuibook/shared'
import { isFunctionWord } from '@yuibook/shared'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, elsewhere, ownMeaning, type Place, phraseDraft, phraseOf, type Sentence, type Spot, sentenceDraft, useData, wordDraft } from '../../data/index.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { Bone, BookText, Button, Field, Pressable } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { useOpenResult } from '../lookup/index.ts'
import { SaveButton, useNote } from '../saving/index.ts'
import { SpeakWord, WordFace } from '../word/index.ts'

export const placeOf = (book: Book, s: Sentence): Place => ({ book, index: s.index })

/** 书里的词的收藏内容，和它在这一句里的意思。用户给它写过自己的意思，就用自己的 */
export function useWord(book: Book, s: Sentence, word: Word) {
  const library = useData((x) => x.library)
  const draft = wordDraft(library, placeOf(book, s), word)
  const meaning = useData((x) => ownMeaning(x, draft.id, { id: s.id, bookId: book.id, ...(draft.source.from === 'book' && draft.source.slot !== undefined && { slot: draft.source.slot }), meaning: word.meaning }, book.record.explainLang))
  return { draft, meaning }
}
/** 能收藏的词：助词有意思时才能 */
export const canSave = (word: Word): boolean => !!word.meaning || !isFunctionWord(word)

const Faint = styled('span')({ color: role('on-surface-variant') })
/** 一个词在这一句里的意思。还没有时，说明是在等，还是没有 */
export function WordMeaning({ ex, book, word, meaning }: { ex: Explaining; book: Book; word: Word; meaning: string }) {
  const { t } = useTranslation('explain')
  const small = isFunctionWord(word)
  const missing = !meaning && !small && !phraseOf(ex.s, word)
  // 没有接上 AI 时，别处解释过的可以参考，但是要写明不是这一句的
  const other = useData((x) => (missing && ex.trouble === 'key' ? elsewhere(x.library, book.lang.code, word, book.record.explainLang) : ''))
  if (meaning) return meaning
  if (!missing) return null
  if (ex.asking) return <Bone width={5} />
  if (ex.trouble) return other && <Faint>{t('elsewhere', { meaning: other })}</Faint>
  return <Faint>{t('none')}</Faint>
}

const Link = styled(Pressable)({
  position: 'relative',
  borderRadius: radius.small,
  font: 'inherit',
  color: 'inherit',
  userSelect: 'text',
  // 只有一个字的词也按得准。右边挨着朗读，多出来的往左边放
  '&::after': { content: '""', position: 'absolute', inset: '-8px 0 -8px auto', width: 'calc(100% + 10px)', minWidth: 44 },
})
/** 去看这个词的全部内容 */
export const useOpenWord = (book: Book, s: Sentence, word: Word) => {
  const open = useOpenResult()
  return () => void open({ type: 'word', lang: book.lang.code, lemma: word.lemma, reading: word.lemmaReading, bookId: book.id, sentenceId: s.id })
}
/** 解析里的词，写原形，点了去看这个词的全部内容 */
export function WordLink({ book, s, word }: { book: Book; s: Sentence; word: Word }) {
  const { t } = useTranslation('explain')
  const open = useOpenWord(book, s, word)
  return (
    <Link className="word" data-testid={ids.reader.wordLink} data-id={word.lemma} title={t('lookUp')} onClick={open}>
      <BookText as="b" lang={book.lang}>
        {word.lemma}
      </BookText>
    </Link>
  )
}
/** 一句里的一个词：原形、朗读、书里的写法、词性、重音和意思 */
export function WordInSentence({ book, ex, word, meaning, spots, action, children }: { book: Book; ex: Explaining; word: Word; meaning: string; spots: Spot[]; action?: ReactNode; children?: ReactNode }) {
  return (
    <WordFace lang={book.lang} native={book.record.explainLang} word={word} name={<WordLink book={book} s={ex.s} word={word} />} meaning={<WordMeaning ex={ex} book={book} word={word} meaning={meaning} />} spots={spots} speakId={ids.reader.speakWord} action={action}>
      {children}
    </WordFace>
  )
}
/** 助词这类平时不解释。想知道的可以单独查 */
export function LookUpWord({ book, s, word }: { book: Book; s: Sentence; word: Word }) {
  const { t } = useTranslation('explain')
  const open = useOpenWord(book, s, word)
  if (word.meaning || !isFunctionWord(word)) return null
  return (
    <Button testId={ids.explain.lookUp} size="small" onClick={open} sx={{ color: 'inherit', m: '2px 0 -4px -10px' }}>
      {t('lookUp')}
    </Button>
  )
}

const PhraseRoot = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto 44px',
  overflowWrap: 'anywhere',
  alignItems: 'start',
  '& .phrase': { fontSize: '1.25em', lineHeight: 1.4, fontWeight: 600, marginRight: 8 },
  '& small': { fontSize: '.9em', lineHeight: 1.5 },
  '& > button': { marginTop: -4 },
})
/** 拆开看意思就不对的几个词，合起来是什么意思 */
export function Phrase({ book, s, phrase, className }: { book: Book; s: Sentence; phrase: NonNullable<Sentence['phrases']>[number]; className?: string }) {
  const { t } = useTranslation(['explain', 'reader'])
  const draft = phraseDraft(placeOf(book, s), phrase)
  const meaning = useData((x) => ownMeaning(x, draft.id, { id: s.id, bookId: book.id, ...(draft.source.from === 'book' && draft.source.slot !== undefined && { slot: draft.source.slot }), meaning: phrase.meaning }, book.record.explainLang))
  return (
    <PhraseRoot className={className} data-testid={ids.explain.phrase} data-id={draft.text}>
      <div>
        <BookText as="b" className="phrase" lang={book.lang}>
          {draft.text}
        </BookText>
        <small>{t('phrase')}</small>
        <p>{meaning}</p>
      </div>
      <SpeakWord testId={ids.reader.speakWord} lang={book.lang.code} word={{ lemma: draft.text, pos: 'X', type: 'phrase' }} />
      <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('reader:favoriteWord')} />
    </PhraseRoot>
  )
}
/** 助词没有解释时，写它是什么 */
export function ParticleName({ book, word }: { book: Book; word: Word }) {
  const terms = termsOf(book.lang.code, book.record.explainLang)
  return <small lang={terms.lang}>{terms.word(word)}</small>
}
export const readingOf = (word: Word, text: string): string => (word.reading && word.reading !== text ? word.reading : '')

export function SaveSentence({ book, s }: { book: Book; s: Sentence }) {
  const { t } = useTranslation('reader')
  return <SaveButton draft={sentenceDraft(placeOf(book, s))} testId={ids.reader.save} size="medium" label={t('favoriteSentence')} />
}
export function NoteField({ book, s, inputRef, rows = 2 }: { book: Book; s: Sentence; inputRef?: React.Ref<HTMLTextAreaElement>; rows?: number }) {
  const { t } = useTranslation('reader')
  const [text, setText] = useNote(sentenceDraft(placeOf(book, s)))
  return <Field testId={ids.reader.note} label={t('note')} hideLabel look="note" multiline minRows={rows} maxRows={5} value={text} onChange={setText} placeholder={t('notePlaceholder')} {...(inputRef ? { inputRef } : {})} />
}
