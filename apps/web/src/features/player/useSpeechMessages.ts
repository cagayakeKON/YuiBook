import type { TFunction } from 'i18next'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { onSpeechTrouble } from '../../engine/speech/index.ts'
import { toast } from '../../ui/index.ts'
import { onStuck, player } from './player.ts'

const WHY = { offline: 'offline', 'openrouter.key': 'key', 'openrouter.credit': 'credit', 'openrouter.busy': 'busy', 'openrouter.refused': 'refused', content: 'refused', 'speech.bad': 'bad', 'ai.response': 'bad', 'storage.cache': 'read' } as const
/** 为什么念不了 */
export const whyNot = (code: string, t: TFunction<'player'>): string => t(`speech.why.${code in WHY ? WHY[code as keyof typeof WHY] : 'other'}`)

/** 念不了、存不下时说一声。整个应用只用一次 */
export function useSpeechMessages(): void {
  const { t } = useTranslation('player')
  useEffect(() => {
    const off = [
      onSpeechTrouble((code) => toast(code === 'space' ? t('speech.space') : t('speech.fallback', { why: whyNot(code, t) }))),
      onStuck(({ bookId, index, code }) => toast(t('speech.stuck', { why: whyNot(code, t) }), { label: t('speech.goOn'), passing: true, run: () => player.playBook(bookId, index, { system: true }) })),
    ]
    return () => {
      for (const f of off) f()
    }
  }, [t])
}
