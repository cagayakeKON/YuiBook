import type { FavoriteKind } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import type { FavoriteDraft } from './data/index.ts'
import { Button, createDialogStore, toast } from './ui/index.ts'

/** 好几个功能都会打开的弹窗。弹窗本身在各自的功能里，这里只有开关 */
export const editSentenceDialog = createDialogStore<{ bookId: string; sentenceId: string }>()

export interface EditFavorite {
  explainLang?: string
  /** 改哪一条，还没收藏的也可以。没有就是新增 */
  draft?: FavoriteDraft | undefined
  /** 新增时先填上的 */
  text?: string
  kind?: FavoriteKind
  tags?: string[]
  /** 保存以后。改了内容，编号会变 */
  onSaved?(id: string): void
}
export const editFavoriteDialog = createDialogStore<EditFavorite>()
export const tagDialog = createDialogStore<{ ids: string[]; hidden?: number; onSaved?(): void }>()
export const manageTagsDialog = createDialogStore<null>()

/** 关掉弹窗。写过东西又没保存的，可以接着改 */
export function useCloseDraft(dialog: { close(): void; reopen(): void }, changed: boolean): () => void {
  const { t } = useTranslation()
  return () => {
    dialog.close()
    if (changed) toast(t('message.notSaved'), { label: t('action.continueEditing'), passing: true, run: dialog.reopen })
  }
}
/** 弹窗右下角的取消和保存 */
export function SaveActions({ cancelId, saveId, onCancel, saveLabel }: { saveLabel?: string; cancelId: string; saveId: string; onCancel(): void }) {
  const { t } = useTranslation()
  return (
    <>
      <Button testId={cancelId} onClick={onCancel}>
        {t('action.cancel')}
      </Button>
      <Button testId={saveId} variant="filled" type="submit">
        {saveLabel ?? t('action.save')}
      </Button>
    </>
  )
}
