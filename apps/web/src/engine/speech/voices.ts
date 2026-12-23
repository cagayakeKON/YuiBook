/** 声音听起来怎么样。文字在 sound.json 的 voices */
export type Manner = 'bright' | 'upbeat' | 'clear' | 'firm' | 'lively' | 'young' | 'breezy' | 'easy' | 'breathy' | 'smooth' | 'deep' | 'soft' | 'even' | 'mature' | 'forward' | 'friendly' | 'casual' | 'gentle' | 'learned' | 'warm'

/** Gemini 的 30 种声音，Google 给每一种写了一个词。几个 Gemini 朗读模型都一样 */
export const VOICES: Readonly<Record<string, Manner>> = {
  Sulafat: 'warm',
  Vindemiatrix: 'gentle',
  Achernar: 'soft',
  Achird: 'friendly',
  Gacrux: 'mature',
  Schedar: 'even',
  Kore: 'firm',
  Orus: 'firm',
  Alnilam: 'firm',
  Charon: 'clear',
  Iapetus: 'clear',
  Erinome: 'clear',
  Rasalgethi: 'clear',
  Algieba: 'smooth',
  Despina: 'smooth',
  Callirrhoe: 'easy',
  Umbriel: 'easy',
  Aoede: 'breezy',
  Zephyr: 'bright',
  Autonoe: 'bright',
  Leda: 'young',
  Puck: 'upbeat',
  Laomedeia: 'upbeat',
  Sadachbia: 'lively',
  Fenrir: 'lively',
  Pulcherrima: 'forward',
  Zubenelgenubi: 'casual',
  Sadaltager: 'learned',
  Enceladus: 'breathy',
  Algenib: 'deep',
}
export const MANNERS: ReadonlySet<Manner> = new Set(Object.values(VOICES))
/** 现在的模型能选哪些。别家的模型有自己的一套；还没有取到列表时，按 Gemini 的 */
export const voicesOf = (listed: readonly string[]): string[] => {
  const known = Object.keys(VOICES)
  if (!listed.length || listed.some((v) => v in VOICES)) return listed.length ? [...known.filter((v) => listed.includes(v)), ...listed.filter((v) => !(v in VOICES))] : known
  return [...listed]
}
