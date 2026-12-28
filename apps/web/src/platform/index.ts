import { background } from '../errors.ts'
import { isAndroidNative, saveNativeFile } from './android/bridge.ts'
import * as notify from './android/notify.ts'
import * as openFile from './android/openFile.ts'
import { nativePlayer } from './android/player.ts'
import * as androidAi from './android/requests.ts'
import * as androidTransfer from './android/transfer.ts'
import { hasNativeSession, hasNativeVault, mirrorNativeSession, removeNativeSession } from './android/vault.ts'
import { desktop, isDesktop } from './desktop/bridge.ts'
import { bindDesktopFiles } from './desktop/files.ts'
import { desktopAiQueue } from './desktop/requests.ts'
import { desktopTransfer } from './desktop/transfer.ts'
import { saveText as webSaveText } from './web/files.ts'

export { hasNativeAudioTranscoder, nativeConcatAndCompress, nativeReadAudioBlob, nativeRemuxVbrMp3 } from './android/audio.ts'
export { bindAndroidBackButton, bindReaderVolume, isAndroidNative, pickNativeLookupImage, saveNativeFile, setReaderImmersive, syncNativeLayoutMetrics, syncNativeSystemBars } from './android/bridge.ts'
export { bindTaskNotifications, requestBackgroundNotificationPermission, showNativeNotification } from './android/notify.ts'
export type { IncomingFile } from './android/openFile.ts'
export { hasNativePlayer, nativePlayer } from './android/player.ts'
export type { NativeAiBatchItem, NativeAiBatchStatus, NativeAiQueueEvent, NativeAiUnackedSummary } from './android/requests.ts'
export type { NativeTransferSummary } from './android/transfer.ts'
export { hasNativeSession, hasNativeVault, mirrorNativeSecret, mirrorNativeSession, removeNativeSecret, removeNativeSession } from './android/vault.ts'
export { desktop, enterDesktop, isDesktop, onDesktop, secretsReady } from './desktop/bridge.ts'
export { reportPlaying, reportTheme, reportWork } from './desktop/shell.ts'
export type * from './types.ts'
export * from './updates.ts'
export * from './web/audio.ts'
export * from './web/awake.ts'
export * from './web/device.ts'
export { canDrop, copyText, coverImage, fitImage, hasMouse, keepStorage, prefersReducedMotion, shortOf, shouldFocus, shrinkImage } from './web/files.ts'
export * from './web/mediaSession.ts'
export * from './web/pwa.ts'

/**
 * 每样能力各选各的：安卓和 Windows 桌面版都有后台传输、后台 AI 和打开文件，音量键、转码和原生播放只有安卓有。
 * 两边的用法相同，上面的交接和恢复（engine/native）不分平台。
 */
export const nativeTransfer = isDesktop() ? desktopTransfer : androidTransfer.nativeTransfer
export const hasNativeTransfer = (): boolean => isDesktop() || androidTransfer.hasNativeTransfer()
export const nativeAiQueue = isDesktop() ? desktopAiQueue : androidAi.nativeAiQueue
export const hasNativeAiQueue = (): boolean => isDesktop() || androidAi.hasNativeAiQueue()
export const bindFileOpen = (receive: (file: openFile.IncomingFile) => void): (() => void) => (isDesktop() ? bindDesktopFiles : openFile.bindFileOpen)(receive)
export const setNotificationLanguage = async (language: string): Promise<void> => void (await (desktop()?.language({ language }) ?? notify.setNotificationLanguage(language)))

/** 平台统一文本保存：Android 原生壳走 MediaStore.Downloads，桌面版问存在哪里，浏览器走 <a download> */
export function saveText(name: string, text: string): void {
  const bridge = desktop()
  if (bridge) {
    void background(() => bridge.fileSave({ name, text }), { area: 'app', code: 'app.download', level: 'error', visible: true })
    return
  }
  if (isAndroidNative()) {
    void background(() => saveNativeFile(name, text, 'text/plain;charset=utf-8'), { area: 'app', code: 'app.download', level: 'error', visible: true })
    return
  }
  webSaveText(name, text)
}

/**
 * 创建按目标空间动态隔离的原生会话与空间暂停桥，供 data/sync/session.ts 安装。
 * 每次写入/删除/暂停均显式传入目标 space，不固化登录前的 SPACE。
 */
export function createNativeSessionBridge(defaultSpace = '') {
  const bridge = desktop()
  if (bridge)
    return {
      // 桌面版的 token 是主进程给的记号
      save: async (server: string, account: string, handle: string, space = defaultSpace) => void (await bridge.sessionBind({ space, server, account, handle })),
      remove: async (server: string, space = defaultSpace) => void (await bridge.sessionDrop({ space, server, keepBackground: false })),
      has: (server: string, space = defaultSpace) => bridge.sessionHas({ space, server }),
      pauseSpace: async (space = defaultSpace) => void (await bridge.workPause({ space })),
    }
  return {
    save: (server: string, accountId: string, token: string, space = defaultSpace) => (hasNativeVault() ? mirrorNativeSession(space, server, accountId, token) : Promise.resolve()),
    remove: (server: string, space = defaultSpace) => (hasNativeVault() ? removeNativeSession(space, server) : Promise.resolve()),
    has: (server: string, space = defaultSpace) => (hasNativeVault() ? hasNativeSession(space, server) : Promise.resolve(false)),
    pauseSpace: async (space = defaultSpace) => {
      await Promise.allSettled([nativeTransfer.pauseSpace(space), nativeAiQueue.pauseSpace(space), nativePlayer.stopSpace(space)])
    },
  }
}
