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
    try {
      session?.setActionHandler(name, f)
    } catch {
      // 有的浏览器不认识其中几个按钮，少几个没有关系
    }
  }
}
export function showMediaSession(info: { title: string; artist: string; image: string } | null, playing: boolean): void {
  if (!session) return
  session.playbackState = playing ? 'playing' : info ? 'paused' : 'none'
  if (info) session.metadata = new MediaMetadata({ title: info.title, artist: info.artist, artwork: info.image ? [{ src: info.image }] : [] })
}
