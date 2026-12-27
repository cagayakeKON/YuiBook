import { background } from '../errors.ts'
import { isAndroidNative, nativeBridge, nativeOnVoices, nativeSilence, nativeSpeak, nativeVoiceName, saveNativeFile } from './android/bridge.ts'
import { nativePlayer } from './android/player.ts'
import { nativeAiQueue } from './android/requests.ts'
import { nativeTransfer } from './android/transfer.ts'
import { hasNativeSession, hasNativeVault, mirrorNativeSession, removeNativeSession } from './android/vault.ts'
import type { SpeechEvents } from './types.ts'
import { saveText as webSaveText } from './web/files.ts'
import { onVoices as webOnVoices, silence as webSilence, speak as webSpeak, voiceName as webVoiceName } from './web/speech.ts'

export { hasNativeAudioTranscoder, nativeConcatAndCompress, nativeReadAudioBlob, nativeRemuxVbrMp3 } from './android/audio.ts'
export { bindAndroidBackButton, isAndroidNative, pickNativeLookupImage, saveNativeFile, syncNativeLayoutMetrics, syncNativeSystemBars } from './android/bridge.ts'
export { requestBackgroundNotificationPermission, showNativeNotification } from './android/notify.ts'
export { hasNativePlayer, nativePlayer } from './android/player.ts'
export { hasNativeAiQueue, type NativeAiBatchItem, type NativeAiUnackedSummary, nativeAiQueue } from './android/requests.ts'
export { hasNativeTransfer, type NativeTransferSummary, nativeTransfer } from './android/transfer.ts'
export { hasNativeSession, hasNativeVault, mirrorNativeSecret, mirrorNativeSession, removeNativeSecret, removeNativeSession } from './android/vault.ts'
export { saveTextFile } from './saveFile.ts'
export type * from './types.ts'
export * from './web/audio.ts'
export * from './web/awake.ts'
export * from './web/device.ts'
export { canDrop, copyText, coverImage, fitImage, keepStorage, prefersReducedMotion, shortOf, shouldFocus, shrinkImage } from './web/files.ts'
export * from './web/mediaSession.ts'
export * from './web/pwa.ts'

/** 平台统一文本保存：Android 原生壳走 MediaStore.Downloads，浏览器走 <a download> */
export function saveText(name: string, text: string): void {
  if (isAndroidNative()) {
    void background(() => saveNativeFile(name, text, 'text/plain;charset=utf-8'), { area: 'app', code: 'app.download', level: 'error', visible: true })
    return
  }
  webSaveText(name, text)
}

/** 平台统一系统朗读：Android 原生壳优先走 Android TextToSpeech */
export const voiceName = (lang: string): string | null => (nativeBridge() ? nativeVoiceName(lang) : null) ?? webVoiceName(lang)
export const onVoices = (listener: () => void): (() => void) => (nativeBridge() ? nativeOnVoices(listener) : webOnVoices(listener))
export const speak = (text: string, lang: string, rate: number, callbacks: SpeechEvents | (() => void)): boolean => {
  const events: SpeechEvents = typeof callbacks === 'function' ? { onEnd: callbacks } : callbacks
  return nativeBridge() ? nativeSpeak(text, lang, rate, events) : webSpeak(text, lang, rate, events)
}
export const silence = (): void => {
  if (nativeBridge()) nativeSilence()
  webSilence()
}

/**
 * 创建按目标空间动态隔离的原生会话与空间暂停桥，供 data/sync/session.ts 安装。
 * 每次写入/删除/暂停均显式传入目标 space，不固化登录前的 SPACE。
 */
export function createNativeSessionBridge(defaultSpace = '') {
  return {
    save: (server: string, accountId: string, token: string, space = defaultSpace) => (hasNativeVault() ? mirrorNativeSession(space, server, accountId, token) : Promise.resolve()),
    remove: (server: string, space = defaultSpace) => (hasNativeVault() ? removeNativeSession(space, server) : Promise.resolve()),
    has: (server: string, space = defaultSpace) => (hasNativeVault() ? hasNativeSession(space, server) : Promise.resolve(false)),
    pauseSpace: async (space = defaultSpace) => {
      await Promise.allSettled([nativeTransfer.pauseSpace(space), nativeAiQueue.pauseSpace(space), nativePlayer.stopSpace(space)])
    },
  }
}
