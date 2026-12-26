import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { onVoices, silence, speak, voiceName } from './speech.ts'

class FakeUtterance {
  voice: unknown = null
  lang = ''
  rate = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((e: { error?: string }) => void) | null = null
  text: string
  constructor(text: string) {
    this.text = text
  }
}

function setupSynth(voices = [{ name: 'JaVoice', lang: 'ja-JP' }]) {
  const utterances: FakeUtterance[] = []
  const listeners = new Set<() => void>()
  let canceled = 0
  let throwOnSpeak: Error | null = null
  const synth = {
    getVoices: () => voices,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    cancel() {
      canceled++
    },
    speak(u: FakeUtterance) {
      if (throwOnSpeak) throw throwOnSpeak
      utterances.push(u)
    },
  }
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  return {
    utterances,
    listeners,
    canceled: () => canceled,
    setThrow(err: Error | null) {
      throwOnSpeak = err
    },
  }
}

beforeEach(() => vi.unstubAllGlobals())
afterEach(() => vi.unstubAllGlobals())

describe('platform/web/speech', () => {
  test('查询声音名称与订阅 voiceschanged', () => {
    const { listeners } = setupSynth([{ name: 'Kyoko', lang: 'ja_JP' }])
    expect(voiceName('ja')).toBe('Kyoko')
    expect(voiceName('en')).toBeNull()
    const fn = vi.fn()
    const off = onVoices(fn)
    for (const l of listeners) l()
    expect(fn).toHaveBeenCalledTimes(1)
    off()
    expect(listeners.size).toBe(0)
  })

  test('没有可用声音或没有 speechSynthesis 时返回 false', () => {
    const { canceled } = setupSynth([])
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    expect(speak('雨', 'ja', 1, { onStart, onEnd, onError })).toBe(false)
    expect(canceled()).toBe(1)
    expect([onStart, onEnd, onError].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])

    vi.stubGlobal('speechSynthesis', undefined)
    expect(voiceName('ja')).toBeNull()
    expect(speak('雨', 'ja', 1, { onStart, onEnd, onError })).toBe(false)
  })

  test('接受朗读后不会提前触发 onStart，仅在真正 onstart 触发一次，并在 onend 后忽略晚到事件', () => {
    const { utterances } = setupSynth()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    expect(speak('雨', 'ja', 1.2, { onStart, onEnd, onError })).toBe(true)
    const u = utterances[0]
    expect(u).toBeDefined()
    expect(u?.rate).toBe(1.2)
    expect(onStart).not.toHaveBeenCalled()

    u?.onstart?.()
    u?.onstart?.()
    expect(onStart).toHaveBeenCalledTimes(1)

    const endRef = u?.onend
    const errRef = u?.onerror
    endRef?.()
    endRef?.()
    errRef?.({ error: 'synthesis-failed' })
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
    expect(u?.onstart).toBeNull()
    expect(u?.onend).toBeNull()
    expect(u?.onerror).toBeNull()
  })

  test('接受朗读但只收到 onerror（无 start/end）时，绝不触发 onStart 且上报错误', () => {
    const { utterances } = setupSynth()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    expect(speak('雨', 'ja', 1, { onStart, onEnd, onError })).toBe(true)
    const u = utterances[0]
    const err = { error: 'synthesis-failed' }
    const startRef = u?.onstart
    const endRef = u?.onend
    u?.onerror?.(err)
    startRef?.()
    endRef?.()
    expect(onStart).not.toHaveBeenCalled()
    expect(onEnd).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith({ reason: 'synthesis-failed', cause: err })
  })

  test('silence 取消后，旧 utterance 晚到的 start/end/error 全部忽略', () => {
    const { utterances } = setupSynth()
    const onStart = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    speak('雨', 'ja', 1, { onStart, onEnd, onError })
    const u = utterances[0]
    silence()
    u?.onstart?.()
    u?.onerror?.({ error: 'canceled' })
    u?.onend?.()
    expect([onStart, onEnd, onError].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
  })

  test('新一次 speak 覆盖旧朗读时，旧回调全部失效，只响应新的回调', () => {
    const { utterances } = setupSynth()
    const first = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() }
    const second = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() }
    speak('雨', 'ja', 1, first)
    speak('雪', 'ja', 1, second)
    utterances[0]?.onstart?.()
    utterances[0]?.onerror?.({ error: 'interrupted' })
    utterances[0]?.onend?.()
    expect([first.onStart, first.onEnd, first.onError].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])

    utterances[1]?.onstart?.()
    utterances[1]?.onend?.()
    expect(second.onStart).toHaveBeenCalledTimes(1)
    expect(second.onEnd).toHaveBeenCalledTimes(1)
    expect(second.onError).not.toHaveBeenCalled()
  })

  test('synth.speak 同步抛错时上报 onError，兼容仅传 onEnd 回调', () => {
    const { setThrow, utterances } = setupSynth()
    const boom = new Error('boom')
    setThrow(boom)
    const onError = vi.fn()
    expect(speak('雨', 'ja', 1, { onEnd: vi.fn(), onError })).toBe(true)
    expect(onError).toHaveBeenCalledWith({ cause: boom })

    setThrow(null)
    const onEnd = vi.fn()
    expect(speak('晴', 'ja', 1, onEnd)).toBe(true)
    utterances.at(-1)?.onend?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})
