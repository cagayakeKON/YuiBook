import { styled } from '@mui/material/styles'
import { isFunctionWord } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, editSentence, faceOf, hasLetters, run, type Sentence, useData, wordText } from '../../data/index.ts'
import { editSentenceDialog, SaveActions, useCloseDraft } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Dialog, Field, Fold, Seal, TextInput, toast } from '../../ui/index.ts'
import { quietFor, useSentenceActions } from './useSentenceActions.ts'

const Where = styled('span')({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', '& > [lang]': { marginRight: 14 } })
const Hint = styled('p')({ fontSize: typeSize.caption, lineHeight: '20px', marginTop: 8, color: role('on-surface-variant'), '&[role=alert]': { color: role('error') } })
/** 每个词一行：词、读音、意思 */
const WordList = styled('ul')(({ theme }) => ({
  display: 'grid',
  gap: 6,
  '& > li': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) minmax(0,1.6fr)', gap: 6, alignItems: 'center' },
  '& b': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600, overflowWrap: 'anywhere' },
  '& b small': { display: 'block', color: role('on-surface-variant'), fontWeight: 400, fontSize: typeSize.captionSmall, lineHeight: '18px' },
  '& .MuiInputBase-root': { borderRadius: corner.chip, padding: '8px 12px' },
  [theme.breakpoints.down('sm')]: {
    '& > li': { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', paddingBlock: 6 },
    '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` },
    '& > li > :last-child': { gridColumn: '1/-1' },
  },
}))
const Tools = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: '0 8px', margin: '14px -12px -8px', '& .MuiButton-startIcon': { margin: '0 -2px 0 -2px', '& > svg': { width: 20, height: 20 } } })

const lines = (value: string) =>
  value
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean)
function Editor({ book, s, open }: { book: Book; s: Sentence; open: boolean }) {
  const { t } = useTranslation(['reader', 'common'])
  const { merge, remove } = useSentenceActions()
  // 打开时的样子。保存以前别处改了它，也以这时看到的为准
  const [from] = useState(() => ({ native: book.record.explainLang, translation: s.translation, structure: s.structure, words: s.words }))
  const [start] = useState(() => {
    const words = s.words
      .filter((w) => (!isFunctionWord(w) || w.meaning) && hasLetters(wordText(s, w)))
      .map((w) => {
        const text = wordText(s, w)
        const [a, b] = w.at
        const context = s.text.indexOf(text) !== s.text.lastIndexOf(text) ? `${s.text.slice(Math.max(0, a - 5), a)}【${text}】${s.text.slice(b, b + 5)}` : ''
        return { key: w.at.join(), text, context, reading: w.reading === text ? '' : (w.reading ?? ''), meaning: w.meaning }
      })
    return { text: s.text, translation: s.translation, structure: s.structure, words }
  })
  const [form, setForm] = useState(start)
  const [empty, setEmpty] = useState(false)
  const set = (key: 'text' | 'translation' | 'structure') => (value: string) => {
    setEmpty(false)
    setForm((f) => ({ ...f, [key]: value }))
  }
  const setWord = (n: number, change: { reading?: string; meaning?: string }) => setForm((f) => ({ ...f, words: f.words.map((w, i) => (i === n ? { ...w, ...change } : w)) }))
  const changed = JSON.stringify(form) !== JSON.stringify(start)
  const texts = lines(form.text)
  const undo = t('common:action.undo')
  const close = useCloseDraft(editSentenceDialog, changed)
  // 要改字了，声音先停下
  useEffect(() => {
    if (open) quietFor(book)
  }, [open, book])
  const save = () => {
    if (!texts.length) return setEmpty(true)
    editSentenceDialog.close()
    if (!changed) return
    const mine = new Map(form.words.filter((w, i) => w.reading !== start.words[i]?.reading || w.meaning !== start.words[i]?.meaning).map((w) => [w.key, w]))
    const words = from.words.map((w) => {
      const x = mine.get(w.at.join())
      if (!x) return w
      const reading = x.reading === (w.reading === x.text ? '' : (w.reading ?? '')) ? w.reading : x.reading.trim() || undefined
      return { ...w, reading, meaning: x.meaning.trim() }
    })
    quietFor(book)
    const back = run(editSentence({ bookId: book.id, sentenceId: s.id, texts, translations: lines(form.translation), structure: form.structure.trim(), words, from }))
    toast(texts.length > 1 ? t('split', { count: texts.length }) : t('common:message.saved'), { label: undo, run: back })
  }
  const leave = (f: (book: Book, s: Sentence) => void) => () => {
    if (changed) return
    editSentenceDialog.close()
    f(book, s)
  }
  const lang = book.lang.code
  return (
    <Dialog
      testId={ids.reader.editDialog}
      open={open}
      size="form"
      title={t('edit.title')}
      onClose={close}
      onSubmit={save}
      description={
        <Where>
          <Seal face={faceOf(book)} size={32} />
          <BookText lang={book.lang}>{book.title}</BookText>
          {t('common:sentenceOf', { n: s.index + 1, total: book.sentences.length })}
        </Where>
      }
      actions={<SaveActions cancelId={ids.reader.editCancel} saveId={ids.reader.editSave} onCancel={close} />}
    >
      <Field testId={ids.reader.editText} label={t('edit.text')} value={form.text} onChange={set('text')} lang={lang} book multiline maxRows={8} error={empty} sx={{ fontSize: typeSize.subtitleLarge, lineHeight: '32px' }} />
      <Hint {...(empty ? { role: 'alert' } : {})}>{empty ? t('edit.empty') : t('edit.textHint')}</Hint>
      {texts.length > 1 && (
        <Hint data-testid={ids.reader.splitPreview} data-state={texts.length}>
          {t('edit.willSplit', { count: texts.length })}
          {texts.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行号就是保存后的顺序
            <BookText key={i} as="span" lang={book.lang} style={{ display: 'block', overflowWrap: 'anywhere' }}>
              {i + 1}. {line}
            </BookText>
          ))}
        </Hint>
      )}
      <Field testId={ids.reader.editTranslation} label={t('edit.translation')} value={form.translation} onChange={set('translation')} multiline maxRows={8} placeholder={t('edit.optional')} />
      <Field testId={ids.reader.editStructure} label={t('edit.structure')} value={form.structure} onChange={set('structure')} multiline maxRows={8} placeholder={t('edit.optional')} />
      {form.words.length > 0 && (
        <Fold
          testId={ids.reader.editWords}
          open={!s.translation}
          title={
            <>
              {t('edit.words')}
              <Hint as="small" sx={{ m: 0 }}>
                {t('edit.wordCount', { count: form.words.length })}
              </Hint>
            </>
          }
        >
          <WordList>
            {form.words.map((w, n) => (
              <li key={w.key}>
                <BookText as="b" lang={book.lang}>
                  {w.text}
                  {w.context && <small>{w.context}</small>}
                </BookText>
                <TextInput testId={ids.reader.editReading} label={t('edit.readingOf', { word: w.context || w.text })} look="field" value={w.reading} placeholder={t('edit.reading')} onChange={(reading) => setWord(n, { reading })} input={{ 'data-id': w.key, lang }} />
                <TextInput testId={ids.reader.editMeaning} label={t('edit.meaningOf', { word: w.context || w.text })} look="field" value={w.meaning} placeholder={t('edit.meaning')} onChange={(meaning) => setWord(n, { meaning })} input={{ 'data-id': w.key }} />
              </li>
            ))}
          </WordList>
        </Fold>
      )}
      {changed && <Hint>{t('edit.saveFirst')}</Hint>}
      <Tools>
        {book.sentences[s.index + 1]?.chapter === s.chapter && (
          <Button testId={ids.reader.editMerge} disabled={changed} icon="merge" onClick={leave(merge)}>
            {t('menu.merge')}
          </Button>
        )}
        <Button testId={ids.reader.editDelete} disabled={changed} icon="delete" color="error" onClick={leave(remove)}>
          {t('menu.delete')}
        </Button>
      </Tools>
    </Dialog>
  )
}
/** 全应用共用一个 */
export function EditSentenceDialog() {
  const { open, value, session } = editSentenceDialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  const s = book?.sentences[book.indexOf(value?.sentenceId)]
  return book && s ? <Editor key={session} book={book} s={s} open={open} /> : null
}
