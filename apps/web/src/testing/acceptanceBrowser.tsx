import type { ReactNode } from 'react'
import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { Providers } from '../app/Providers.tsx'
import { setBackgroundPlayback } from '../data/index.ts'
import { chooseModel, SYSTEM_VOICE } from '../engine/models.ts'
import { MiniPlayer, player, SpeakButton, useMiniPlayer, useSpeechMessages } from '../features/player/index.ts'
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

interface FakeSpeechUtterance {
  voice: unknown
  lang: string
  rate: number
  text: string
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((e: { error?: string }) => void) | null
}

let utterances: FakeSpeechUtterance[] = []
let cancelCount = 0

function installControlledSpeech() {
  utterances = []
  cancelCount = 0
  class ControlledUtterance implements FakeSpeechUtterance {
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
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [{ name: 'TestVoice', lang: 'ja-JP' }],
    cancel() {
      cancelCount++
    },
    speak(u: FakeSpeechUtterance) {
      utterances.push(u)
    },
  })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: ControlledUtterance, configurable: true, writable: true })
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true })
}

export async function mountSpeechLifecycle() {
  await startI18n('zh-Hans')
  chooseModel('speech', { id: SYSTEM_VOICE, name: '' })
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
  return { count: utterances.length, cancels: cancelCount, state: player.getState() }
}
export function fireSpeech(index: number, kind: 'start' | 'end' | 'error', reason?: string) {
  const u = utterances[index]
  if (!u) return
  if (kind === 'start') u.onstart?.()
  else if (kind === 'end') u.onend?.()
  else u.onerror?.(reason ? { error: reason } : {})
}

let setRouteBook: ((bookId: string | undefined) => void) | null = null

function BackgroundHost() {
  const [bookId, setBookId] = useState<string | undefined>('rasho')
  setRouteBook = setBookId
  useSpeechMessages(bookId)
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
