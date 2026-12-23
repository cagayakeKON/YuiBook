import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, contentStore, getData, loadChapters, run, setAudio } from '../../data/index.ts'
import { lrcName, markOf, writeLrc } from '../../engine/align/index.ts'
import { copyText, saveText } from '../../platform/index.ts'
import { toast } from '../../ui/index.ts'
import { isPlaying, player } from '../player/index.ts'

/** 移除录音，把每句的时间写成歌词 */
export function useRecording(book: Book) {
  const { t } = useTranslation(['sound', 'common'])
  const undoable = useCallback((back: () => void) => ({ label: t('common:action.undo'), run: back }), [t])
  const lyrics = async () => {
    // 歌词是整本的，没有读进来的章先读
    const { chapters } = book.record
    const [packs] = await Promise.all([contentStore.loadText(book.record, chapters), loadChapters(book.id, chapters)])
    return writeLrc(getData().library.book(book.id) ?? book, await markOf(packs))
  }
  return {
    undoable,
    remove() {
      if (isPlaying(book.id)) player.stop()
      toast(t('removed'), undoable(run(setAudio({ bookId: book.id, audio: null }))))
    },
    copy: async () => toast((await copyText(await lyrics())) ? t('lrcCopied') : t('common:message.copyFailed')),
    save: async () => saveText(lrcName(book.title), await lyrics()),
  }
}
