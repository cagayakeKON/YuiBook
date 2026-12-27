import type { ReactNode } from 'react'
import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Providers } from '../app/Providers.tsx'
import { setBackgroundPlayback } from '../data/index.ts'
import { sounds } from '../engine/speech/index.ts'
import { MiniPlayer, player, SpeakButton, useMiniPlayer, useSpeechMessages } from '../features/player/index.ts'
import { openSettings } from '../features/settings/index.ts'
import { startI18n } from '../i18n/index.ts'
import { ids } from '../testids.ts'
import { Toaster } from '../ui/index.ts'

let activeRoot: Root | null = null

function mountInRoot(node: ReactNode) {
  const root = document.getElementById('root')
  if (!root) throw new Error('root')
  activeRoot?.unmount()
  activeRoot = createRoot(root)
  activeRoot.render(node)
}

// 复用真实的播放桥，只控制缓存命中、浏览器开始播放的时机和媒体时钟。
type PendingAudio = { start(): void; fail(): void; end(): void }
let attempts: PendingAudio[] = []
function installControlledSpeech() {
  attempts = []
  sounds.ready = (w) => ({ url: `blob:${w.key}`, from: 0, to: 10 })
  sounds.played = async () => {}
  const media = HTMLMediaElement.prototype
  let src = ''
  let time = 0
  Object.defineProperties(media, {
    src: {
      configurable: true,
      get: () => src,
      set: (s: string) => {
        src = s
      },
    },
    currentTime: {
      configurable: true,
      get: () => time,
      set: (t: number) => {
        time = t
      },
    },
    readyState: { configurable: true, get: () => 4 },
  })
  media.pause = () => {}
  media.play = () =>
    new Promise<void>((resolve, reject) => {
      if (src.startsWith('data:')) return resolve()
      const index = attempts.length
      attempts.push({
        start: resolve,
        fail: () => reject(new DOMException('Failed', 'NotAllowedError')),
        end: () => {
          if (index === attempts.length - 1) time = 11
        },
      })
    })
}

export async function mountSpeechLifecycle() {
  await startI18n('zh-Hans')
  player.dismiss()
  installControlledSpeech()
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <Providers>
          <SpeakButton testId={ids.favorites.itemSpeak} clip={{ text: '輪郭', lang: 'ja' }} />
          <SpeakButton testId={ids.reader.speakWord} clip={{ text: '髪', lang: 'ja' }} />
          <Toaster testId={ids.app.toast} />
        </Providers>
      ),
    },
  ])
  mountInRoot(<RouterProvider router={router} />)
}

export function speechState() {
  return { count: attempts.length, state: player.getState() }
}
export function fireSpeech(index: number, kind: 'start' | 'end' | 'error') {
  attempts[index]?.[kind === 'error' ? 'fail' : kind]()
}

let setRouteBook: ((bookId: string | undefined) => void) | null = null

function BackgroundHost() {
  const [bookId, setBookId] = useState<string | undefined>('rasho')
  setRouteBook = setBookId
  useSpeechMessages(openSettings, bookId)
  const bar = useMiniPlayer()
  return (
    <>
      {bar && <MiniPlayer />}
      <Toaster testId={ids.app.toast} />
    </>
  )
}

export async function mountBackgroundGuard() {
  await startI18n('zh-Hans')
  setBackgroundPlayback(false)
  player.dismiss()
  installControlledSpeech()
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <Providers>
          <BackgroundHost />
        </Providers>
      ),
    },
  ])
  mountInRoot(<RouterProvider router={router} />)
}

export function simulateRouteLeave(nextBookId?: string) {
  setRouteBook?.(nextBookId)
}

export function forceBackgroundState(on: boolean) {
  setBackgroundPlayback(on)
}

export function probeMiniPlayerWhileOff() {
  setBackgroundPlayback(false)
  player.setState({ bookId: 'rasho', index: 0, playing: false, bar: true })
}
