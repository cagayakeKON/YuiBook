import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { soundTable, useSettings } from '../../data/index.ts'
import { chosenModel, SYSTEM_VOICE } from '../../engine/models.ts'
import { openrouter } from '../../engine/openrouter/index.ts'
import { sentencePrefix, VOICES } from '../../engine/speech/index.ts'

/** on 用 AI 朗读；key 还没有密钥；system 用户选了系统的声音 */
export function useSpeechOn(): 'on' | 'key' | 'system' {
  const connected = useStore(openrouter.connection, (c) => c.state === 'on')
  const model = useSettings((s) => chosenModel('speech', s.models).id)
  return model === SYSTEM_VOICE ? 'system' : connected ? 'on' : 'key'
}
/** 这种声音听起来怎么样。别家的模型不知道，是空的 */
export function useMannerOf(): (voice: string) => string {
  const { t } = useTranslation('player')
  return (voice) => {
    const manner = VOICES[voice]
    return manner ? t(`manner.${manner}`) : ''
  }
}
/** 声音的名字和听起来怎么样，“Sulafat · 温暖”。换行时不拆开 */
export function useVoiceLabel(): (voice: string) => string {
  const mannerOf = useMannerOf()
  return (voice) => [voice, mannerOf(voice)].filter(Boolean).join('\u00a0·\u00a0')
}
const NONE: ReadonlySet<string> = new Set()
/** 一本书用这种声音念过、存着的句子。会跟着变 */
export function useSpokenProgress(bookId: string, voice: string): ReadonlySet<string> | null {
  const prefix = sentencePrefix(bookId, voice)
  const [found, setFound] = useState<{ prefix: string; ids: ReadonlySet<string> } | null>(null)
  useEffect(() => soundTable.watch(prefix, (keys) => setFound({ prefix, ids: new Set(keys.map((k) => k.slice(prefix.length))) })), [prefix])
  return found?.prefix === prefix ? found.ids : null
}
export function useSpoken(bookId: string, voice: string): ReadonlySet<string> {
  return useSpokenProgress(bookId, voice) ?? NONE
}
