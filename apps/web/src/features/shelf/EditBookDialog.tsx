import { styled } from '@mui/material/styles'
import { isNativeLang } from '@yuibook/languages'
import type { BookRecord } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, bookVolume, dataStore, faceOf, fullText, isChanged, resetBook, rewriteBook, run, type Undo, updateBook, useData } from '../../data/index.ts'
import { originalOf } from '../../data/start.ts'
import { SaveActions, useCloseDraft } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { Button, ChoiceRow, Cover, Dialog, Field, FieldRow, FootNote, NativePick, Pressable, toast } from '../../ui/index.ts'
import { changeCover, editBook } from './actions.ts'

const CoverPick = styled(Pressable)(({ theme }) => ({ ...theme.typography.button, width: '100%', borderRadius: radius.book, backgroundImage: 'none', color: role('primary'), textAlign: 'center', '& > span:last-of-type': { display: 'block', padding: '8px 0' } }))

const SHORT = 600
function Editor({ book, open }: { book: Book; open: boolean }) {
  const { t } = useTranslation(['shelf', 'common'])
  const { sample, look, cover } = book.record
  // 全文只有短的、全部读进来了的书才在这里改。长的在阅读里一句一句改
  const [whole] = useState(() => !sample && book.chapters.length === 1 && book.sentences.length <= SHORT && book.sentences.every(Boolean))
  const [start] = useState(() => ({ title: book.title, volume: book.record.volume ?? '', author: book.author, section: book.section, explainLang: book.record.explainLang, text: whole ? fullText(book) : '' }))
  const [form, setForm] = useState(start)
  const [original, setOriginal] = useState<BookRecord | null>(null)
  useEffect(() => {
    if (sample) void originalOf(book.id).then(setOriginal)
  }, [sample, book.id])
  const canReset = useData((s) => original !== null && isChanged(s, original))
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  const changed = (Object.keys(form) as (keyof typeof form)[]).some((k) => form[k] !== start[k])
  const undoable = (text: string, undo: () => void) => toast(text, { label: t('common:action.undo'), run: undo })
  const close = useCloseDraft(editBook, changed)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (saving) return
    if (!changed) return editBook.close()
    setSaving(true)
    const session = editBook.use.getState().session
    // 先在原语言下改正文，换编号时还能带走界面上已有的解释。
    const undos: Undo[] = []
    if (form.text.trim() && form.text !== start.text) undos.push(run(rewriteBook({ bookId: book.id, text: form.text })))
    undos.unshift(
      run(
        updateBook({
          bookId: book.id,
          ...(form.title !== start.title && form.title.trim() && { title: form.title.trim() }),
          ...(form.volume !== start.volume && { volume: form.volume.trim() }),
          ...(form.author !== start.author && { author: form.author.trim() }),
          ...(form.section !== start.section && { section: form.section.trim() }),
          ...(form.explainLang !== start.explainLang && isNativeLang(form.explainLang) && { explainLang: form.explainLang }),
        }),
      ),
    )
    try {
      await dataStore.confirmed()
    } catch (error) {
      // 写入失败由数据层统一提醒，保留表单供重试。
      if (!(error instanceof Error && error.message === 'storage.unsaved')) throw error
      return
    } finally {
      setSaving(false)
    }
    if (editBook.use.getState().session !== session) return
    editBook.close()
    undoable(t('common:message.saved'), () => {
      for (const undo of undos) undo()
    })
  }
  const reset = () => {
    if (!original) return
    editBook.close()
    undoable(t('edit.resetDone', { title: original.title }), run(resetBook({ original })))
  }
  const lang = book.lang.code
  return (
    <Dialog
      testId={ids.shelf.editDialog}
      open={open}
      size="wide"
      title={t('edit.title')}
      onClose={() => {
        if (!saving) close()
      }}
      onSubmit={save}
      aside={
        <CoverPick data-testid={ids.shelf.editCover} onClick={() => changeCover.open(book.id)}>
          <Cover face={{ ...faceOf({ ...book, record: { look, cover } }), title: form.title.trim() || book.title }} />
          <span>{t('cover.title')}</span>
        </CoverPick>
      }
      extra={
        original &&
        canReset && (
          <Button testId={ids.shelf.editReset} icon="restore" onClick={reset}>
            {t('edit.reset')}
          </Button>
        )
      }
      actions={
        <SaveActions
          cancelId={ids.shelf.editCancel}
          saveId={ids.shelf.editSave}
          onCancel={() => {
            if (!saving) close()
          }}
        />
      }
    >
      <FieldRow>
        <Field testId={ids.shelf.editTitle} label={t('edit.name')} value={form.title} onChange={set('title')} lang={lang} book maxLength={80} />
        <Field testId={ids.shelf.editAuthor} label={t('edit.author')} value={form.author} onChange={set('author')} lang={lang} book placeholder={t('edit.optional')} />
      </FieldRow>
      <Field testId={ids.shelf.editVolume} label={t('edit.volume')} value={form.volume} onChange={set('volume')} maxLength={4} placeholder={bookVolume(book, form.title, '') || t('edit.autoVolume')} />
      <ChoiceRow sx={{ mt: 3 }}>
        <span>{t('common:originalLanguage')}</span>
        <span>{t(`common:language.${lang as keyof typeof import('@yuibook/locales').resources['zh-Hans']['common']['language']}`)}</span>
      </ChoiceRow>
      <ChoiceRow>
        <span>{t('common:explainLanguage')}</span>
        <NativePick testId={ids.shelf.editExplainLanguage} label={t('common:explainLanguage')} value={form.explainLang} onChange={set('explainLang')} />
      </ChoiceRow>
      {form.explainLang !== start.explainLang && (
        <FootNote role="status" data-testid={ids.shelf.editExplainHint}>
          {sample ? t('edit.sampleLanguage') : t('edit.changeLanguage')}
        </FootNote>
      )}
      {!whole ? (
        <Field testId={ids.shelf.editSection} label={t('edit.section')} value={form.section} onChange={set('section')} lang={lang} book placeholder={t('edit.optional')} />
      ) : (
        <Field testId={ids.shelf.editText} label={t('edit.text')} value={form.text} onChange={set('text')} lang={lang} book area="min(34vh,320px)" />
      )}
      {!whole && <FootNote sx={{ mt: 2 }}>{t('edit.sectionHint')}</FootNote>}
      <FootNote sx={{ mt: 2 }}>{whole ? t('edit.ownHint') : t('edit.sampleHint')}</FootNote>
    </Dialog>
  )
}
export function EditBookDialog() {
  const { open, value, session } = editBook.use()
  const book = useData((s) => s.library.book(value))
  return book ? <Editor key={session} book={book} open={open} /> : null
}
