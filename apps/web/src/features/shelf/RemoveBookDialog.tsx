import { fromBook } from '@yuibook/shared'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, cleanup, explainTable, removeBook, run, soundTable, useData } from '../../data/index.ts'
import { attempt, handleFailure } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { Button, createDialogStore, Dialog, RadioGroup, RadioOption, toast } from '../../ui/index.ts'

/** 这本书花钱做好、存着的 */
interface Kept {
  speech: number
  explain: number
  bytes: number
  cost: number
}
const dialog = createDialogStore<{ bookId: string; kept: Kept }>()
/** 移除一本书，可以撤销。做过朗读、解释的先问一声要不要留着，因为那是花钱买的 */
export function useRemoveBook(): (book: Book) => Promise<void> {
  const remove = useRemove()
  const { t } = useTranslation('common')
  return async (book) => {
    const result = await attempt(() => Promise.all([soundTable.sizes(), explainTable.sizes()]), { area: 'shelf', code: 'storage.read', level: 'error', message: t('error.storage') })
    if (!result.ok) return
    const [said, explained] = result.value.map((all) => all.find((s) => s.bookId === book.id))
    const kept = { speech: said?.count ?? 0, explain: explained?.count ?? 0, bytes: (said?.bytes ?? 0) + (explained?.bytes ?? 0), cost: (said?.cost ?? 0) + (explained?.cost ?? 0) }
    if (kept.speech || kept.explain) dialog.open({ bookId: book.id, kept })
    else remove(book)
  }
}
function useRemove() {
  const { t } = useTranslation(['shelf', 'common'])
  const favorites = useData((s) => s.records.favorites)
  return ({ id, title }: Book, drop = false) => {
    const count = [...favorites.values()].filter((f) => fromBook(f, id)).length
    const undo = run(removeBook({ bookId: id }))
    const pending = drop ? cleanup.defer(id, (error) => handleFailure(error, { area: 'storage', code: 'storage.cleanup', level: 'error', message: t('remove.failed') })) : null
    toast(count ? t('removedKept', { title, count }) : t('removed', { title }), {
      label: t('common:action.undo'),
      run: () => {
        pending?.cancel()
        undo()
      },
      discard: pending?.discard,
    })
  }
}

export function RemoveBookDialog() {
  const { value, session } = dialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  return book && value ? <Form key={session} book={book} kept={value.kept} /> : null
}
function Form({ book, kept }: { book: Book; kept: Kept }) {
  const { t } = useTranslation(['shelf', 'common'])
  const { open } = dialog.use()
  const [then, setThen] = useState<'keep' | 'drop'>('keep')
  const remove = useRemove()
  const submit = () => {
    dialog.close()
    remove(book, then === 'drop')
  }
  return (
    <Dialog
      testId={ids.shelf.removeDialog}
      open={open}
      title={t('remove.title', { title: book.title })}
      description={t(kept.speech && kept.explain ? 'remove.both' : kept.speech ? 'remove.speech' : 'remove.explain', { speech: kept.speech, explain: kept.explain })}
      onClose={dialog.close}
      onSubmit={submit}
      actions={
        <>
          <Button testId={ids.shelf.removeCancel} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.shelf.removeSubmit} variant="filled" {...(then === 'drop' ? { color: 'error' as const } : {})} type="submit">
            {t('menu.remove')}
          </Button>
        </>
      }
    >
      <RadioGroup<'keep' | 'drop'> label={t('remove.what')} value={then} onChange={setThen}>
        <RadioOption testId={ids.shelf.removeStored} value="keep" title={t('remove.keep')} detail={t('remove.keepHint', { size: kept.bytes })} />
        <RadioOption testId={ids.shelf.removeStored} value="drop" title={t('remove.drop')} detail={t('remove.dropHint', { cost: kept.cost })} />
      </RadioGroup>
    </Dialog>
  )
}
