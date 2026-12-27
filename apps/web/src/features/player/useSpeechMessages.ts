import type { TFunction } from 'i18next'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '../../ui/index.ts'
import { onPlaybackContext, onStuck } from './player.ts'

const WHY = { 'recording.missing': 'recording', offline: 'offline', 'openrouter.key': 'key', 'openrouter.credit': 'credit', 'openrouter.busy': 'busy', 'openrouter.refused': 'refused', content: 'refused', 'speech.bad': 'bad', 'ai.response': 'bad', 'storage.cache': 'read' } as const
/** 为什么念不了 */
export const whyNot = (code: string, t: TFunction<'player'>): string => t(`speech.why.${code in WHY ? WHY[code as keyof typeof WHY] : 'other'}`)

/** 念不了、存不下时说一声。离开阅读或切换书籍时立即作废并收起过期的继续提示。整个应用只用一次 */
export function useSpeechMessages(openSettings: (section: 'keys') => void, readingBookId?: string): void {
  const { t } = useTranslation('player')
  const pending = useRef<{ route: string | undefined; cancel(): void } | null>(null)
  const route = useRef(readingBookId)
  route.current = readingBookId
  useEffect(() => {
    if (pending.current && pending.current.route !== readingBookId) {
      pending.current.cancel()
      pending.current = null
    }
  }, [readingBookId])
  useEffect(() => {
    const clear = () => {
      pending.current?.cancel()
      pending.current = null
    }
    const off = [
      onPlaybackContext(clear),
      onStuck(({ code, goOn }) => {
        clear()
        const originRoute = route.current
        let live = true
        const dismiss = toast(t('speech.stuck', { why: whyNot(code, t) }), {
          label: t(code === 'openrouter.key' ? 'speech.setup' : 'speech.retry'),
          passing: true,
          run: () => {
            if (!live || route.current !== originRoute) return
            live = false
            pending.current = null
            if (code === 'openrouter.key') openSettings('keys')
            else goOn?.()
          },
        })
        pending.current = {
          route: originRoute,
          cancel() {
            live = false
            dismiss()
          },
        }
      }),
    ]
    return () => {
      clear()
      for (const f of off) f()
    }
  }, [t, openSettings])
}
