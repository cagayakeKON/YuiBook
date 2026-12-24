import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { Clip } from '../../engine/playback.ts'
import { codeOf } from '../../engine/send.ts'
import { toast, withUndo } from '../../ui/index.ts'
import { redo } from './player.ts'
import { whyNot } from './useSpeechMessages.ts'

/** 重新念：好了马上放，能换回去；没做成还是原来的 */
export function useRedo(): (clip: Clip) => void {
  const { t } = useTranslation(['player', 'common'])
  return useCallback(
    (clip) => {
      toast(t('speech.redoing'))
      void withUndo(
        () => redo(clip),
        t('speech.redone'),
        t('common:action.undo'),
        (error) => ({ area: 'player', level: 'error', code: 'playback.redo', message: t('speech.redoFailed', { why: whyNot(codeOf(error), t) }) }),
      )
    },
    [t],
  )
}
