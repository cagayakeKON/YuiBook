import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book } from '../../data/index.ts'
import { detachRecording, lrcName, lyricsFor } from '../../engine/align/index.ts'
import { attempt, background } from '../../errors.ts'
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
      const result = await attempt(() => detachRecording(book.id), { area: 'player', code: 'storage.write', level: 'error', message: t('common:error.storage') })
      if (result.ok) toast(t('removed'), undoable(result.value))
    },
    copy: () => background(async () => toast((await copyText(await lyrics())) ? t('lrcCopied') : t('common:message.copyFailed')), { area: 'player', level: 'error', code: 'storage.read', message: t('common:message.copyFailed') }),
    save: () =>
      background(
        async () => {
          const path = await saveText(lrcName(book.title), await lyrics())
          if (path) toast(t('lrcSaved', { path }))
        },
        { area: 'player', level: 'error', code: 'app.download', message: t('lrcSaveFailed') },
      ),
  }
}
