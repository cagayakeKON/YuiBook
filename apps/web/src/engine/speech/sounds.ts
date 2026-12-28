import { language } from '@yuibook/languages'
import { chapterOf } from '@yuibook/shared'
import { BYTES_PER_SECOND, type Ledger, nameHere, type SoundRow, type SoundTable } from '../../data/index.ts'
import { background } from '../../errors.ts'
import { type Price, tokensOf } from '../models.ts'
import type { Said } from '../openrouter/speak.ts'
import type { Piece } from '../playback.ts'
import { paidWrites, readPaid, saveLocally } from '../save.ts'
import { codeOf, type OnRetry } from '../send.ts'
import { sentencePrefix, type Wanted } from './key.ts'
import type { Press } from './press.ts'

/** Gemini 的声音，1 秒 25 个 token */
export const TOKENS_PER_SECOND = 25
/** 手上最多留几个文件。一句约 60 KB */
const MOST = 80
/** 坏的、被拒绝的，自动再试一次 */
const TRIES = 2
/** 这几种只是这一句的毛病，别的句子照常 */
const OWN = ['openrouter.refused', 'content', 'speech.bad']
export const isOwnFault = (code: string): boolean => OWN.includes(code)

export interface SoundTools {
  table: SoundTable
  ledger: Ledger
  speak(ask: { model: string; voice: string; text: string; style: string }, patient: boolean, running: () => boolean, onRetry?: OnRetry): Promise<Said>
  press: Press['press']
  /** 用哪个模型，这个模型叫得出的声音。不知道有哪些时是空的 */
  model(): { id: string; voices: readonly string[]; price: Price | null }
  /** 存第一个以前，请浏览器不要自动清理 */
  keep(): void
  /** 存不下了 */
  onFull?(): void
  /** 记了一笔估的，可以去问实际的了 */
  onGuess(): void
  now?(): number
}
/** 再快也要念这么久。标点不出声，不算 */
export function leastSeconds(lang: string, text: string): number {
  const { seconds } = language(lang)
  return Math.max(0.1, (seconds(text.replace(/[^\p{L}\p{N}]/gu, '')) - seconds('')) * 0.35)
}

/** 要一个声音：先查，没有才请求。别处只能从这里要，这样才不会多花钱 */
export function createSounds(tools: SoundTools) {
  const { table, ledger, now = Date.now } = tools
  /** 已经拿在手上、马上能放的 */
  const hand = new Map<string, SoundRow>()
  const urls = new Map<string, string>()
  const underway = new Map<string, Promise<SoundRow>>()
  /** 这次打开以后，念不了的那几句。不反复花钱去试 */
  const hopeless = new Map<string, string>()
  let any = false
  const writes = paidWrites('speech')
  const scope = (w: Wanted) => {
    if (!w.bookId) return w.key
    const prefix = sentencePrefix(w.bookId, w.voice)
    return prefix + chapterOf(w.key.slice(prefix.length))
  }
  void background(
    async () => {
      const found = await table.any()
      any ||= found
    },
    { area: 'speech', code: 'storage.read', level: 'warning', recovering: true },
  )
  const nameOf = (w: Wanted) => `${w.key}\n${w.strict ? w.text : ''}`
  const fits = (row: SoundRow | undefined, w: Wanted): row is SoundRow => {
    if (!row) return false
    if (row.text === w.text) return true
    if (w.strict) return false
    // 旧版的单词键虽然含有读音，实际送去念的却可能是汉字。
    const { plain } = language(w.lang).speech
    return plain(row.text) === plain(w.text)
  }

  const keepUrl = (file: string, sound: Blob) => {
    const url = URL.createObjectURL(sound)
    urls.set(file, url)
    for (const [old, at] of urls) {
      if (urls.size <= MOST) break
      urls.delete(old)
      URL.revokeObjectURL(at)
    }
    return url
  }
  /** 最近用过的排到后面，满了先丢最久没用的 */
  const urlOf = (file: string): string | undefined => {
    const url = urls.get(file)
    if (url) {
      urls.delete(file)
      urls.set(file, url)
    }
    return url
  }
  const pieceOf = (row: SoundRow): Piece | null => {
    const url = urlOf(row.file)
    return url ? { url, from: row.from, to: row.to, fileId: row.file, version: row.madeAt } : null
  }
  /** 拿到手上。文件不见了就是 null */
  const take = async (row: SoundRow): Promise<Piece | null> => {
    if (!urls.has(row.file)) {
      const sound = await readPaid(() => table.sound(row.file))
      if (!sound) return null
      if (!urls.has(row.file)) keepUrl(row.file, sound)
      // 一章接成一个文件的，里面每一句都拿到手上，一句接一句时不用停下来再查
      if (row.from > 0 || row.to * BYTES_PER_SECOND < sound.size - 1) for (const r of await table.inFile(row.file)) hand.set(r.key, r)
    }
    hand.set(row.key, row)
    return pieceOf(row)
  }
  const ready = (w: Wanted): Piece | null => {
    const row = hand.get(w.key)
    return fits(row, w) ? pieceOf(row) : null
  }
  /** 存着的，念的是现在的文字，也不比 since 旧 */
  const stored = async (w: Wanted, since = 0): Promise<SoundRow | null> => {
    const row = await readPaid(() => table.get(w.key))
    return fits(row, w) && row.madeAt >= since ? row : null
  }

  /** 请求一次，存好。钱已经花了的都记下来，坏的也记 */
  async function request(w: Wanted, patient: boolean, onRetry?: OnRetry): Promise<{ row: SoundRow; back: () => Promise<void> }> {
    const { text } = w
    const { speech } = language(w.lang)
    const group = scope(w)
    let code = 'speech.bad'
    for (let n = 0; n < TRIES; n++) {
      writes.check(group)
      const { id: model, voices, price } = tools.model()
      // 换了别家的模型，没有选的那种声音，就用它的第一种
      const voice = voices.length && !voices.includes(w.voice) ? (voices[0] as string) : w.voice
      let said: Said
      try {
        said = await tools.speak({ model, voice, text, style: speech.style }, patient, () => !writes.blocked(group), onRetry)
      } catch (error) {
        code = codeOf(error)
        if (!isOwnFault(code)) throw error
        continue
      }
      const { seconds, mp3 } = await tools.press(said.sound, said.type, leastSeconds(w.lang, text))
      const input = tokensOf(text + speech.style)
      const output = Math.ceil(seconds * TOKENS_PER_SECOND)
      const cost = price ? input * price.input + output * price.output : 0
      const what = { use: 'speech' as const, model, bookId: w.bookId }
      await saveLocally('usage', async () => {
        await ledger.add(what, { requests: 1, input, output, seconds, cost, guessed: 1 }, said.id ? { id: said.id, sound: w.key } : undefined)
        tools.onGuess()
      })
      if (!mp3) continue
      const at = now()
      const row: SoundRow = { key: w.key, lang: w.lang, voice: w.voice, model, text, file: `${w.file}-${at.toString(36)}.mp3`, from: 0, to: mp3.length / BYTES_PER_SECOND, input, output, cost, uses: 0, madeAt: at }
      const back = await save(row, mp3, patient, group)
      return { row, back }
    }
    hopeless.set(nameOf(w), code)
    throw new Error(code)
  }
  /** 先存好再播放。人正等着听、又存不下的，这次先放在手上，不白花钱 */
  async function save(row: SoundRow, mp3: Uint8Array<ArrayBuffer>, patient: boolean, group: string): Promise<() => Promise<void>> {
    if (!any) tools.keep()
    any = true
    const old = hand.get(row.key)
    const hold = () => {
      keepUrl(row.file, new Blob([mp3], { type: 'audio/mpeg' }))
      hand.set(row.key, row)
    }
    let back: (() => Promise<void>) | undefined
    let undone = false
    try {
      await writes.save(group, async (retry) => {
        if (retry && (undone || ((await table.get(row.key))?.madeAt ?? 0) > row.madeAt)) return
        back = await table.put(row, mp3)
      })
    } catch (error) {
      if (patient) throw error
      tools.onFull?.()
    }
    if (!patient) hold()
    return async () => {
      undone = true
      await back?.()
      if (old && !back) hand.set(row.key, old)
      else hand.delete(row.key)
    }
  }
  /** 同一个声音，几个标签页也只有一个在要 */
  const alone = <T>(key: string, work: () => Promise<T>): Promise<T> => (globalThis.navigator?.locks ? (navigator.locks.request(nameHere(`yuibook.speech.${key}`), work) as Promise<T>) : work())

  /** 没有就去要。同时要同一个的，都等同一个结果；已经发出去的不取消，收到照样存 */
  function make(w: Wanted, patient: boolean, since = 0, onRetry?: OnRetry): Promise<SoundRow> {
    const name = nameOf(w)
    const old = underway.get(name)
    if (old) return old
    const work = alone(w.key, async () => {
      // 排队的时候，别的标签页可能已经做好了
      const found = await stored(w, since)
      if (found) return found
      const wrong = hopeless.get(name)
      if (wrong) throw new Error(wrong)
      return (await request(w, patient, onRetry)).row
    }).finally(() => underway.delete(name))
    underway.set(name, work)
    return work
  }

  return {
    /** 这台设备存不下了。不要再提前做 */
    isFull: writes.pending,
    ready,
    isUnderway: (w: Wanted): boolean => underway.has(nameOf(w)),
    isHopeless: (w: Wanted): boolean => hopeless.has(nameOf(w)),
    /** 存着的拿到手上。没有是 null，不会去请求 */
    async find(w: Wanted): Promise<Piece | null> {
      const now = ready(w)
      if (now) return now
      const row = await stored(w)
      return row && take(row)
    },
    /** 一定要拿到。没有就请求 */
    async get(w: Wanted, { patient = false } = {}): Promise<Piece> {
      const now = ready(w)
      if (now) return now
      const piece = await take(await make(w, patient))
      if (!piece) throw new Error('speech.lost')
      return piece
    },
    /** 只要存好，不用拿到手上。生成一章时用，比 since 旧的重新念。返回这次花了多少，本来就有的是 0 */
    async store(w: Wanted, since = 0, onRetry?: OnRetry): Promise<number> {
      if (await stored(w, since)) return 0
      return (await make(w, true, since, onRetry)).cost
    },
    has: async (w: Wanted, since = 0): Promise<boolean> => (await stored(w, since)) !== null,
    /** 重新念。新的做好以前旧的不动，没做成就还用旧的。返回换回旧的函数 */
    redo(w: Wanted): Promise<() => Promise<void>> {
      return alone(w.key, async () => {
        hopeless.delete(nameOf(w))
        return (await request(w, false)).back
      })
    },
    /** 放了一次。第一次是刚买的，以后每次都是省下的 */
    async played(w: Wanted): Promise<void> {
      const row = hand.get(w.key)
      if (!row) return
      hand.set(w.key, { ...row, uses: row.uses + 1 })
      await table.change(w.key, (r) => ({ uses: r.uses + 1 }))
      if (row.uses > 0) await saveLocally('usage', () => ledger.add({ use: 'speech', model: row.model, bookId: w.bookId }, { reused: 1, savedCost: row.cost, savedTokens: row.input + row.output }))
    },
    /** 存着的变了（接成了一个文件，或者删掉了），手上的不要了 */
    forget(prefix: string): void {
      for (const key of hand.keys()) if (key.startsWith(prefix)) hand.delete(key)
    },
  }
}
export type Sounds = ReturnType<typeof createSounds>
