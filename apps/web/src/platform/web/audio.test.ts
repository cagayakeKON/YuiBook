import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createAudio } from './audio.ts'

/** 换录音时，浏览器按那一刻的 crossOrigin 去取。把每次取的都记下来 */
const asked: { src: string; crossOrigin: string | null }[] = []
let el: FakeAudio
class FakeAudio extends EventTarget {
  constructor() {
    super()
    el = this
  }
  preload = ''
  crossOrigin: string | null = null
  playbackRate = 1
  readyState = 1
  currentTime = 0
  paused = true
  #src = ''
  get src() {
    return this.#src
  }
  set src(url: string) {
    this.#src = new URL(url, location.href).href
    // 和浏览器一样：换地址就从头来，停着，倍速也回到 1
    this.currentTime = 0
    this.paused = true
    this.playbackRate = 1
    asked.push({ src: this.#src, crossOrigin: this.crossOrigin })
  }
  async play() {
    if (this.#src.endsWith('/whole')) throw new DOMException('', 'NotSupportedError')
    this.paused = false
  }
  pause() {
    this.paused = true
  }
}
beforeEach(() => {
  asked.length = 0
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('location', { href: 'https://books.example.com/read/1', origin: 'https://books.example.com' })
})
afterEach(() => vi.unstubAllGlobals())

test('只有另一个网址上的录音带着登录去听，听完换回本机的就不带了', async () => {
  const audio = createAudio()
  await audio.play('/api/files/listen/me/1', 0, 1)
  await audio.play('https://sync.example.com/api/files/listen/me/1', 0, 1)
  await audio.play('blob:https://books.example.com/one', 0, 1)
  await audio.play('data:audio/wav;base64,AA', 0, 1)
  await audio.play('https://books.example.com/api/files/listen/me/2', 0, 1)
  expect(asked).toEqual([
    { src: 'https://books.example.com/api/files/listen/me/1', crossOrigin: null },
    { src: 'https://sync.example.com/api/files/listen/me/1', crossOrigin: 'use-credentials' },
    { src: 'blob:https://books.example.com/one', crossOrigin: null },
    { src: 'data:audio/wav;base64,AA', crossOrigin: null },
    { src: 'https://books.example.com/api/files/listen/me/2', crossOrigin: null },
  ])
})
test('同一个录音接着放，不重新取', async () => {
  const audio = createAudio()
  const url = 'https://sync.example.com/api/files/listen/me/1'
  await audio.play(url, 0, 1)
  await audio.play(url, 30, 1.2)
  expect(asked).toHaveLength(1)
  expect(audio.time()).toBe(30)
})
const IPAD = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15', maxTouchPoints: 5 }
const IPHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 }
const ANDROID = { userAgent: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 }
test.each([
  ['iPad', IPAD, 3],
  ['iPhone', IPHONE, 3],
  ['安卓', ANDROID, 1],
])('%s 上点同一个本机声音里的另一句，再点一次同一句', async (_, device, loads) => {
  vi.stubGlobal('navigator', device)
  const audio = createAudio()
  const url = 'blob:https://books.example.com/one'
  await audio.play(url, 10, 1)
  await audio.play(url, 30, 1)
  expect(audio.time()).toBe(30)
  await audio.play(url, 30, 1)
  expect(audio.time()).toBe(30)
  expect(asked).toHaveLength(loads)
})
const ONE = 'blob:https://books.example.com/one'
const AWAY = 'https://sync.example.com/api/files/listen/me/1'
test.each([
  ['iPad', IPAD, 2],
  ['安卓', ANDROID, 1],
])('%s 上单句循环，放着就跳回句首', async (_, device, loads) => {
  vi.stubGlobal('navigator', device)
  const audio = createAudio()
  await audio.play(ONE, 10, 1.25)
  el.currentTime = 14
  audio.seek(10)
  audio.resume()
  expect(audio.time()).toBe(10)
  await vi.waitFor(() => expect(el.paused).toBe(false), { timeout: 250 })
  expect(el.playbackRate).toBe(1.25)
  expect(asked).toHaveLength(loads)
})
test.each([
  ['iPad', IPAD, 2],
  ['安卓', ANDROID, 1],
])('%s 上停下来留出跟读的时间，再重复这一句', async (_, device, loads) => {
  vi.stubGlobal('navigator', device)
  const audio = createAudio()
  await audio.play(ONE, 10, 1)
  el.currentTime = 14
  audio.pause()
  audio.seek(10)
  audio.resume()
  await vi.waitFor(() => expect(el.paused).toBe(false), { timeout: 250 })
  expect(audio.time()).toBe(10)
  expect(asked).toHaveLength(loads)
})
test.each([
  ['iPad', IPAD, 2],
  ['安卓', ANDROID, 1],
])('%s 上停下来留出跟读的时间，再从停的地方读下一句', async (_, device, loads) => {
  vi.stubGlobal('navigator', device)
  const audio = createAudio()
  await audio.play(ONE, 10, 1)
  el.currentTime = 14
  audio.pause()
  audio.resume()
  await vi.waitFor(() => expect(el.paused).toBe(false), { timeout: 250 })
  expect(audio.time()).toBe(14)
  expect(asked).toHaveLength(loads)
})
test('iPad 上放的是切出来的小段，重新载入后还在录音的同一秒', async () => {
  vi.stubGlobal('navigator', IPAD)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:https://books.example.com/piece')
  const whole = 'blob:https://books.example.com/whole'
  const audio = createAudio(
    (url) => (url === whole ? new Blob(['x']) : undefined),
    undefined,
    async () => ({ cut: async () => ({ sound: new Blob(['y']), at: 180, next: 900 }) }),
  )
  await audio.play(whole, 300, 1, { category: 'recording' })
  expect(el.currentTime).toBe(120)
  el.currentTime = 124
  const before = asked.length
  audio.seek(300)
  await vi.waitFor(() => expect(asked).toHaveLength(before + 1), { timeout: 250 })
  expect(el.src).toBe('blob:https://books.example.com/piece')
  expect(el.currentTime).toBe(120)
  expect(audio.time()).toBe(300)
  vi.restoreAllMocks()
})
test('iPad 锁屏时不重新载入，免得停下来', async () => {
  vi.stubGlobal('navigator', IPAD)
  vi.stubGlobal('document', { hidden: true })
  const audio = createAudio()
  await audio.play(ONE, 10, 1)
  await audio.play(ONE, 30, 1)
  audio.seek(10)
  audio.pause()
  audio.resume()
  expect(asked).toHaveLength(1)
  expect(audio.time()).toBe(10)
})
test('iPad 上重新载入时放不出来，照样通知', async () => {
  vi.stubGlobal('navigator', IPAD)
  const audio = createAudio()
  const fail = vi.fn()
  audio.onBroken(fail)
  await audio.play(ONE, 10, 1)
  el.play = () => Promise.reject(new DOMException('', 'NotAllowedError'))
  audio.seek(10)
  await vi.waitFor(() => expect(fail).toHaveBeenCalledTimes(1), { timeout: 250 })
})
test.each([
  ['iPad', IPAD, 1.001],
  ['安卓', ANDROID, 1],
])('%s 上边下边听的不重新取，1 倍速按 %s 放', async (_, device, rate) => {
  vi.stubGlobal('navigator', device)
  const audio = createAudio()
  await audio.play(AWAY, 0, 1)
  await audio.play(AWAY, 30, 1)
  audio.seek(10)
  expect(asked).toHaveLength(1)
  expect(el.playbackRate).toBe(rate)
  audio.setRate(1.25)
  expect(el.playbackRate).toBe(1.25)
  audio.setRate(1)
  expect(el.playbackRate).toBe(rate)
  await audio.play(ONE, 0, 1)
  expect(el.playbackRate).toBe(1)
})
