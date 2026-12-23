/** 系统自带的声音 */
const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
const voiceFor = (lang: string) => synth?.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang))
export const voiceName = (lang: string): string | null => voiceFor(lang)?.name ?? null
/** 声音的名单是慢慢读出来的，读好了通知一声 */
export function onVoices(listener: () => void): () => void {
  synth?.getVoices()
  synth?.addEventListener('voiceschanged', listener)
  return () => synth?.removeEventListener('voiceschanged', listener)
}
export function speak(text: string, lang: string, rate: number, onEnd: () => void): boolean {
  const voice = voiceFor(lang)
  synth?.cancel()
  if (!synth || !voice) return false
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.lang = voice.lang
  u.rate = rate
  u.onend = onEnd
  synth.speak(u)
  return true
}
export const silence = (): void => synth?.cancel()
