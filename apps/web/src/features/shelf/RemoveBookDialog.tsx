import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, cloud, explainTable, removeBook, run, soundTable, useData } from '../../data/index.ts'
import { sentencePrefix } from '../../engine/speech/index.ts'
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
/** 别的设备做的也先拿来，再一起删。只删手上有的，云端的还会回来 */
async function forgetMade(bookId: string): Promise<void> {
  await cloud.freshen(bookId)
  await Promise.all([soundTable.remove(sentencePrefix(bookId)), explainTable.removeBook(bookId)])
}

/** 移除一本书，可以撤销。做过朗读、解释的先问一声要不要留着，因为那是花钱买的 */
export function useRemoveBook(): (book: Book) => Promise<void> {
  const remove = useRemove()
  return async (book) => {
    const [said, explained] = (await Promise.all([soundTable.sizes().catch(() => []), explainTable.sizes().catch(() => [])])).map((all) => all.find((s) => s.bookId === book.id))
    const kept = { speech: said?.count ?? 0, explain: explained?.count ?? 0, bytes: (said?.bytes ?? 0) + (explained?.bytes ?? 0), cost: (said?.cost ?? 0) + (explained?.cost ?? 0) }
    if (kept.speech || kept.explain) dialog.open({ bookId: book.id, kept })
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
function Form({ book, kept }: { book: Book; kept: Kept }) {
  const { t } = useTranslation(['shelf', 'common'])
  const { open } = dialog.use()
  const [then, setThen] = useState<'keep' | 'drop'>('keep')
  const remove = useRemove()
  const submit = () => {
    dialog.close()
    remove(book)
    if (then === 'drop') void forgetMade(book.id).catch(() => undefined)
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
          <Button testId={ids.shelf.removeSubmit} variant="filled" type="submit">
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
