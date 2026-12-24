import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book } from '../../data/index.ts'
import { detachRecording, lrcName, lyricsFor } from '../../engine/align/index.ts'
import { copyText, saveText } from '../../platform/index.ts'
import { toast } from '../../ui/index.ts'
import { isPlaying, player } from '../player/index.ts'

/** 移除录音，把每句的时间写成歌词 */
export function useRecording(book: Book) {
  const { t } = useTranslation(['sound', 'common'])
  const undoable = useCallback((back: () => void) => ({ label: t('common:action.undo'), run: back }), [t])
  const lyrics = () => lyricsFor(book)
  return {
    undoable,
    async remove() {
      if (isPlaying(book.id)) player.stop()
      try {
        const undo = await detachRecording(book.id)
        toast(t('removed'), undoable(undo))
      } catch (error) {
        if (!(error instanceof Error && error.message === 'storage.unsaved')) toast(t('common:error.storage'))
      }
    },
    copy: async () => toast((await copyText(await lyrics())) ? t('lrcCopied') : t('common:message.copyFailed')),
    save: async () => saveText(lrcName(book.title), await lyrics()),
  }
}
