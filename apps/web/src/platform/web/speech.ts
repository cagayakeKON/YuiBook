import type { SpeechEvents } from '../types.ts'

/** 系统自带的声音 */
const getSynth = (): SpeechSynthesis | null => (typeof speechSynthesis === 'undefined' ? null : speechSynthesis)
const voiceFor = (lang: string) =>
  getSynth()
    ?.getVoices()
    .find((v) => v.lang.replace('_', '-').startsWith(lang))
export const voiceName = (lang: string): string | null => voiceFor(lang)?.name ?? null
/** 声音的名单是慢慢读出来的，读好了通知一声 */
export function onVoices(listener: () => void): () => void {
  const synth = getSynth()
  synth?.getVoices()
  synth?.addEventListener('voiceschanged', listener)
  return () => synth?.removeEventListener('voiceschanged', listener)
}
/** 每次新朗读或停止都递增，防止被取消或覆盖的旧 utterance 晚到回调污染当前状态 */
let current = 0
export function speak(text: string, lang: string, rate: number, callbacks: SpeechEvents | (() => void)): boolean {
  const events: SpeechEvents = typeof callbacks === 'function' ? { onEnd: callbacks } : callbacks
  const synth = getSynth()
  const voice = voiceFor(lang)
  const id = ++current
  synth?.cancel()
  if (!synth || !voice) return false
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.lang = voice.lang
  u.rate = rate
  let started = false
  let settled = false
  const clear = () => {
    u.onstart = null
    u.onend = null
    u.onerror = null
  }
  u.onstart = () => {
    if (id !== current || settled || started) return
    started = true
    events.onStart?.()
  }
  u.onend = () => {
    if (id !== current || settled) return
    settled = true
    clear()
    events.onEnd()
  }
  u.onerror = (e) => {
    if (id !== current || settled) return
    settled = true
    clear()
    const reason = typeof (e as SpeechSynthesisErrorEvent | undefined)?.error === 'string' ? (e as SpeechSynthesisErrorEvent).error : undefined
    events.onError?.({ reason, cause: e })
  }
  try {
    synth.speak(u)
  } catch (cause) {
    if (id === current && !settled) {
      settled = true
      clear()
      events.onError?.({ cause })
    }
  }
  return true
}
export const silence = (): void => {
  current++
  getSynth()?.cancel()
}
