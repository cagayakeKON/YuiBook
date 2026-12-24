import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, hasLetters } from '../../data/index.ts'
import { editSentenceDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { ActionMenu } from '../../ui/index.ts'
import { useConnected, useRedoExplain } from '../explain/index.ts'
import { canRedo, clipOf, useRedo } from '../player/index.ts'
import { reader, useReader } from './store.ts'
import { useSentenceActions } from './useSentenceActions.ts'

/** 一句话的菜单：解析里的“更多”，或者在句子上点右键 */
export function SentenceMenu({ book, onListen, onListenOnce }: { book: Book; onListen(index: number): void; onListenOnce(index: number): void }) {
  const { t } = useTranslation(['reader', 'player', 'explain', 'common'])
  const { merge, remove, copy } = useSentenceActions()
  const menu = useReader((s) => s.menu)
  const s = book.sentences[book.indexOf(menu?.id)]
  const redo = useRedo()
  const explain = useRedoExplain()
  const connected = useConnected()
  // 用 AI 念过、存着的才能重新念
  const [said, setSaid] = useState(false)
  useEffect(() => {
    if (!s) return
    let here = true
    void canRedo(clipOf(book, s.index)).then((yes) => here && setSaid(yes))
    return () => {
      here = false
      setSaid(false)
    }
  }, [book, s])
  return (
    <ActionMenu
      control={{ place: s ? (menu?.place ?? null) : null, open: () => undefined, openAt: () => undefined, close: () => reader.menu(null) }}
      label={t('common:action.more')}
      groups={
        s
          ? [
              [
                { testId: ids.reader.menuListen, icon: 'speak', label: t('listenOnce'), onSelect: () => onListenOnce(s.index) },
                { testId: ids.reader.menuListenOn, icon: 'play', label: t('listenFromHere'), onSelect: () => onListen(s.index) },
                said && { testId: ids.reader.menuRedo, icon: 'retry', label: t('player:speech.redo'), onSelect: () => redo(clipOf(book, s.index)) },
                connected && s.explained !== 'no' && hasLetters(s.text) && { testId: ids.reader.menuExplain, icon: 'spark', label: t('explain:redo'), onSelect: () => explain(book, s) },
                {
                  testId: ids.reader.menuNote,
                  icon: 'note',
                  label: t('menu.note'),
                  onSelect: () => {
                    if (useReader.getState().open?.id !== s.id) reader.open(s.id)
                    reader.note()
                  },
                },
                { testId: ids.reader.menuCopy, icon: 'copy', label: t('menu.copy'), onSelect: () => void copy(s) },
              ],
              [
                { testId: ids.reader.menuEdit, icon: 'edit', label: t('menu.edit'), onSelect: () => editSentenceDialog.open({ bookId: book.id, sentenceId: s.id }) },
                book.sentences[s.index + 1]?.chapter === s.chapter && { testId: ids.reader.menuMerge, icon: 'merge', label: t('menu.merge'), onSelect: () => merge(book, s) },
              ],
              [{ testId: ids.reader.menuDelete, icon: 'delete', label: t('menu.delete'), danger: true, onSelect: () => remove(book, s) }],
            ]
          : []
      }
    />
  )
}
