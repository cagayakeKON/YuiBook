import type { AudioPlayer } from '../types.ts'

/** 一瞬间的无声 */
const SILENCE = 'data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='

/** 全应用只有一个播放器，不会两个声音叠在一起 */
export function createAudio(): AudioPlayer {
  const el = new Audio()
  el.preload = 'auto'
  let used = false
  return {
    hold() {
      if (used) return
      el.src = SILENCE
      el.play().then(
        () => {
          used = true
        },
        () => undefined,
      )
    },
    async play(url, from, rate) {
      if (el.src !== new URL(url, location.href).href) el.src = url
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
      if (el.paused) el.play().catch(() => undefined)
    },
    pause: () => el.pause(),
    seek(at) {
      el.currentTime = at
    },
    setRate(rate) {
      el.playbackRate = rate
    },
    time: () => el.currentTime,
    ended: () => el.ended,
    onTime: (listener) => el.addEventListener('timeupdate', listener),
    onBroken: (listener) => el.addEventListener('error', listener),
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
  let context: OfflineAudioContext
  try {
    context = open(8000)
  } catch {
    context = open(44100)
  }
  const wave = await context.decodeAudioData(await file.arrayBuffer()).catch(() => null)
  return wave && { samples: wave.getChannelData(0), rate: wave.sampleRate }
}
