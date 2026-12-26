import { attempt, fallback } from '../../errors.ts'
import type { AudioPlayer } from '../types.ts'

const optional = { area: 'player', code: 'app.capability', level: 'warning', recovering: true } as const

/** 一瞬间的无声 */
const SILENCE = 'data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='

/** 全应用只有一个播放器，不会两个声音叠在一起 */
export function createAudio(): AudioPlayer {
  const el = new Audio()
  el.preload = 'auto'
  let used = false
  let turn = 0
  const broken = new Set<(cause?: unknown) => void>()
  const notify = (cause?: unknown) => {
    turn++
    for (const listener of broken) listener(cause)
  }
  el.addEventListener('error', () => notify(el.error))
  return {
    hold() {
      if (used) return
      el.src = SILENCE
      void attempt(() => el.play(), optional).then((result) => {
        if (result.ok) used = true
      })
    },
    async play(url, from, rate) {
      turn++
      const { href, origin, protocol } = new URL(url, location.href)
      if (el.src !== href) {
        // 另一个网址上的同步服务器要带着登录去听。本机的和这个网站自己的不用
        const away = /^https?:$/.test(protocol) && origin !== location.origin ? 'use-credentials' : null
        if (el.crossOrigin !== away) el.crossOrigin = away
        el.src = url
      }
      el.playbackRate = rate
      if (el.readyState >= 1) el.currentTime = from
      else
        el.addEventListener(
          'loadedmetadata',
          () => {
            el.currentTime = from
          },
          { once: true },
        )
      await el.play()
      used = true
      // 换了录音时，开始播放的一瞬间可能还在开头
      if (Math.abs(el.currentTime - from) > 0.5) el.currentTime = from
      el.playbackRate = rate
    },
    resume() {
      if (!el.paused) return
      const mine = ++turn
      void attempt(() => el.play(), { area: 'player', code: 'playback.failed', level: 'error', visible: true }).then((result) => {
        if (!result.ok && mine === turn && !el.error) notify(result.error)
      })
    },
    pause() {
      turn++
      el.pause()
    },
    seek(at) {
      el.currentTime = at
    },
    setRate(rate) {
      el.playbackRate = rate
    },
    time: () => el.currentTime,
    ended: () => el.ended,
    onTime: (listener) => el.addEventListener('timeupdate', listener),
    onBroken: (listener) => {
      broken.add(listener)
    },
  }
}

/** 读出一个音频文件有多长。读不出来就是 null */
export function audioDuration(file: Blob): Promise<number | null> {
  const url = URL.createObjectURL(file)
  return new Promise<number | null>((resolve) => {
    const probe = new Audio()
    probe.preload = 'metadata'
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : null)
    probe.onerror = () => resolve(null)
    probe.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/** 把一小段录音解开，只要声音有多大。合成一个声道，8000 次一秒就够 */
export async function soundWave(file: Blob): Promise<{ samples: Float32Array; rate: number } | null> {
  if (typeof OfflineAudioContext === 'undefined') return null
  const open = (rate: number) => new OfflineAudioContext(1, 1, rate)
  return fallback(
    async () => {
      let context: OfflineAudioContext
      try {
        context = open(8000)
      } catch {
        context = open(44100)
      }
      const wave = await context.decodeAudioData(await file.arrayBuffer())
      return wave && { samples: wave.getChannelData(0), rate: wave.sampleRate }
    },
    null,
    optional,
  )
}
