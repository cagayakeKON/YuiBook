import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createAudio } from './audio.ts'

/** 换录音时，浏览器按那一刻的 crossOrigin 去取。把每次取的都记下来 */
const asked: { src: string; crossOrigin: string | null }[] = []
class FakeAudio extends EventTarget {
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
    asked.push({ src: this.#src, crossOrigin: this.crossOrigin })
  }
  async play() {
    this.paused = false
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
