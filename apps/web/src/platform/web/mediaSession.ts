import { background } from '../../errors.ts'

interface Controls {
  play(): void
  pause(): void
  previous(): void
  next(): void
}
const session = typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null
/** 锁屏和耳机上的按钮 */
export function bindMediaSession(c: Controls): void {
  const actions: [MediaSessionAction, () => void][] = [
    ['play', c.play],
    ['pause', c.pause],
    ['previoustrack', c.previous],
    ['nexttrack', c.next],
  ]
  for (const [name, f] of actions) {
    // 部分浏览器只支持其中几个按钮，各自尝试。
    void background(() => session?.setActionHandler(name, f), { area: 'player', code: 'app.capability', level: 'warning', recovering: true })
  }
}
export function showMediaSession(info: { title: string; artist: string; image: string } | null, playing: boolean): void {
  if (!session) return
  session.playbackState = playing ? 'playing' : info ? 'paused' : 'none'
  if (info) session.metadata = new MediaMetadata({ title: info.title, artist: info.artist, artwork: info.image ? [{ src: info.image }] : [] })
}
