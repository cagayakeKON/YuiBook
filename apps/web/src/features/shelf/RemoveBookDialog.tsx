import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, removeBook, run, type Stored, soundTable, useData } from '../../data/index.ts'
import { sentencePrefix } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { Button, createDialogStore, Dialog, RadioGroup, RadioOption, toast } from '../../ui/index.ts'

const dialog = createDialogStore<{ bookId: string; kept: Stored }>()

/** 移除一本书，可以撤销。用 AI 念过的先问一声朗读要不要留着，因为那是花钱买的 */
export function useRemoveBook(): (book: Book) => Promise<void> {
  const remove = useRemove()
  return async (book) => {
    const kept = (await soundTable.sizes().catch(() => [])).find((s) => s.bookId === book.id)
    if (kept) dialog.open({ bookId: book.id, kept })
    else remove(book)
  }
}
function useRemove() {
  const { t } = useTranslation(['shelf', 'common'])
  const favorites = useData((s) => s.records.favorites)
  return ({ id, title }: Book) => {
    const count = [...favorites.values()].filter((f) => f.source.from === 'book' && f.source.bookId === id).length
    const undo = run(removeBook({ bookId: id }))
    toast(count ? t('removedKept', { title, count }) : t('removed', { title }), { label: t('common:action.undo'), run: undo })
  }
}

export function RemoveBookDialog() {
  const { value, session } = dialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  return book && value ? <Form key={session} book={book} kept={value.kept} /> : null
}
function Form({ book, kept }: { book: Book; kept: Stored }) {
  const { t } = useTranslation(['shelf', 'common'])
  const { open } = dialog.use()
  const [speech, setSpeech] = useState<'keep' | 'drop'>('keep')
  const remove = useRemove()
  const submit = () => {
    dialog.close()
    remove(book)
    if (speech === 'drop') void soundTable.remove(sentencePrefix(book.id)).catch(() => undefined)
  }
  return (
    <Dialog
      testId={ids.shelf.removeDialog}
      open={open}
      title={t('remove.title', { title: book.title })}
      description={t('remove.about')}
      onClose={dialog.close}
      onSubmit={submit}
      actions={
        <>
          <Button testId={ids.shelf.removeCancel} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.shelf.removeSubmit} variant="filled" type="submit">
            {t('menu.remove')}
          </Button>
        </>
      }
    >
      <RadioGroup<'keep' | 'drop'> label={t('remove.speech')} value={speech} onChange={setSpeech}>
        <RadioOption testId={ids.shelf.removeSpeech} value="keep" title={t('remove.keep')} detail={t('remove.keepHint', { size: Math.max(1, Math.round(kept.bytes / 1e6)) })} />
        <RadioOption testId={ids.shelf.removeSpeech} value="drop" title={t('remove.drop')} detail={t('remove.dropHint', { cost: kept.cost })} />
      </RadioGroup>
    </Dialog>
  )
}
