import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import type { GrammarPoint, Word } from '@yuibook/shared'
import { isFunctionWord } from '@yuibook/shared'
import { type ElementType, type ReactNode, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { type Book, elsewhere, grammarDraft, hasLetters, ownMeaning, type Place, phraseDraft, phraseOf, type Sentence, sentenceDraft, useData, wordDraft, wordText } from '../../data/index.ts'
import { usePosLabel } from '../../i18n/pos.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { Bone, BookText, Button, Field, Pressable, Reserved } from '../../ui/index.ts'
import { Asking, type Explaining, Spoken, type Trouble, TroubleButtons } from '../explain/index.ts'
import { useOpenResult } from '../lookup/index.ts'
import { SaveButton, useNote } from '../saving/index.ts'

/**
 * 一个词可在同一句里反复出现，保留各自词位。点中的功能词有释义时也用完整词卡。
 * 词组单独列，放在它的第一个词前面。
 */
export function listed(s: Sentence, picked: number | null): { main: { word: Word; text: string }[]; particles: { word: Word; text: string }[] } {
  const on = picked === null ? undefined : s.words[picked]
  const all = s.words.map((word) => ({ word, text: wordText(s, word) })).filter(({ text, word }) => hasLetters(text) && (word.meaning || !isFunctionWord(word) || word === on))
  const compact = (w: Word) => isFunctionWord(w) && !(w === on && w.meaning)
  return { main: all.filter((x) => !compact(x.word)), particles: all.filter((x) => compact(x.word)) }
}
export const placeOf = (book: Book, s: Sentence): Place => ({ book, index: s.index })

/** 书里的词的收藏内容，和它在这一句里的意思。用户给它写过自己的意思，就用自己的 */
export function useWord(book: Book, s: Sentence, word: Word) {
  const library = useData((x) => x.library)
  const draft = wordDraft(library, placeOf(book, s), word)
  const meaning = useData((x) => ownMeaning(x, draft.id, { id: s.id, meaning: word.meaning }, book.record.explainLang))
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

const Link = styled(Pressable)({ display: 'inline', verticalAlign: 'baseline', borderRadius: radius.small, font: 'inherit', color: 'inherit', userSelect: 'text' })
const useOpenWord = (book: Book, s: Sentence, word: Word) => {
  const open = useOpenResult()
  return () => void open({ type: 'word', lang: book.lang.code, lemma: word.lemma, reading: word.lemmaReading, bookId: book.id, sentenceId: s.id })
}
/** 解析里的词，点了去看这个词的全部内容 */
export function WordLink({ book, s, word, text, className }: { book: Book; s: Sentence; word: Word; text: string; className?: string }) {
  const { t } = useTranslation('explain')
  const open = useOpenWord(book, s, word)
  return (
    <Link className={className ?? ''} data-testid={ids.reader.wordLink} data-id={word.lemma} title={t('lookUp')} onClick={open}>
      <BookText as="b" lang={book.lang}>
        {text}
      </BookText>
    </Link>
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
  gridTemplateColumns: 'minmax(0,1fr) 44px',
  alignItems: 'start',
  '& .phrase': { fontSize: '1.25em', lineHeight: 1.4, fontWeight: 600, marginRight: 8 },
  '& small': { fontSize: '.9em', lineHeight: 1.5 },
  '& > button': { marginTop: -4 },
})
/** 拆开看意思就不对的几个词，合起来是什么意思 */
export function Phrase({ book, s, phrase, className }: { book: Book; s: Sentence; phrase: NonNullable<Sentence['phrases']>[number]; className?: string }) {
  const { t } = useTranslation(['explain', 'reader'])
  const draft = phraseDraft(placeOf(book, s), phrase)
  const meaning = useData((x) => ownMeaning(x, draft.id, { id: s.id, meaning: phrase.meaning }, book.record.explainLang))
  return (
    <PhraseRoot className={className} data-testid={ids.explain.phrase} data-id={draft.text}>
      <div>
        <BookText as="b" className="phrase" lang={book.lang}>
          {draft.text}
        </BookText>
        <small>{t('phrase')}</small>
        <p>{meaning}</p>
      </div>
      <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('reader:favoriteWord')} />
    </PhraseRoot>
  )
}
/** 原形和读音不从中间断开 */
const Whole = styled('span')({ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere' })
/** 词性、原形和补充说明 */
export function WordTags({ book, word, text }: { book: Book; word: Word; text: string }) {
  const { t } = useTranslation(['pos', 'reader'])
  const label = usePosLabel()
  return (
    <small>
      {label(word, book.lang.code)}
      {word.lemma !== text && <Trans t={t} i18nKey="lemma" values={{ lemma: word.lemma }} components={{ word: <span lang={book.lang.code} />, whole: <Whole /> }} />}
      {word.dictionaryReading && (
        <>
          <br />
          <Whole>{t('reader:dictionaryReading', { reading: word.dictionaryReading })}</Whole>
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
/** 中文的译文大约是原文的几成长 */
const ROOM = 0.75
const Under = styled('div')({ fontSize: '.95em', lineHeight: 1.6, color: role('on-surface-variant'), padding: '4px 0', '& > button': { marginLeft: 4 } })
/** 能自己写译文的几种没做成 */
const CAN_WRITE: Trouble[] = ['key', 'refused', 'bad', 'offline', 'credit', 'badKey', 'model', 'busy']
interface TranslationProps {
  ex: Explaining
  lang: Language
  /** 译文这一行的样子 */
  Line: ElementType
  onWrite(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
}
/** 译文的位置：正在查时写“正在查”，没有做成时写原因。位置事先留好，写出来以后下面不跳 */
export function Translation({ ex, lang, Line, onWrite, extra }: TranslationProps) {
  const { t } = useTranslation(['explain', 'reader'])
  const { s, asking, slow, trouble, gaps, retry } = ex
  const [start] = useState({ asking, had: !!s.translation, letters: asking ? Math.ceil(lang.width(s.text) * ROOM) : 0 })
  if (ex.offer)
    return (
      <Button testId={ids.explain.retry} variant="tonal" icon="spark" onClick={retry}>
        {t('askSentence')}
      </Button>
    )
  // 只有标点的句子，没有要翻的
  if (!s.translation && !asking && !trouble) return null
  const wait = (
    <>
      <Asking slow={slow} extra={extra} />
      <Missing>{t('reader:canLeave')}</Missing>
    </>
  )
  const why = trouble && (
    <Missing data-testid={ids.explain.trouble} data-id={trouble}>
      {t(`trouble.${trouble}`)}
    </Missing>
  )
  return (
    <>
      <Line>
        {s.translation ? (
          <Reserved letters={start.letters} data-testid={ids.reader.translation}>
            {s.translation}
          </Reserved>
        ) : (
          <Reserved letters={start.letters}>{asking ? wait : why}</Reserved>
        )}
      </Line>
      {s.translation && ((asking && start.had) || trouble || gaps) && (
        <Under>
          {asking ? wait : why}
          {gaps && (
            <>
              {t('gaps')}
              <Button testId={ids.explain.fill} size="small" onClick={retry}>
                {t('fill')}
              </Button>
            </>
          )}
        </Under>
      )}
      {trouble && (
        <TroubleButtons trouble={trouble} onRetry={retry}>
          {!s.translation && CAN_WRITE.includes(trouble) && (
            <Button testId={ids.reader.addTranslation} icon="edit" onClick={onWrite}>
              {t('write')}
            </Button>
          )}
        </TroubleButtons>
      )}
      <Spoken asking={asking} slow={slow} done={start.asking && !trouble} />
    </>
  )
}
const Missing = styled('span')({ fontSize: '1rem', lineHeight: '26px', fontWeight: 400, color: role('on-surface-variant') })

export function NoteField({ book, s, inputRef }: { book: Book; s: Sentence; inputRef?: React.Ref<HTMLTextAreaElement> }) {
  const { t } = useTranslation('reader')
  const [text, setText] = useNote(sentenceDraft(placeOf(book, s)))
  return <Field testId={ids.reader.note} label={t('note')} hideLabel look="note" multiline minRows={2} maxRows={5} value={text} onChange={setText} placeholder={t('notePlaceholder')} {...(inputRef ? { inputRef } : {})} />
}
