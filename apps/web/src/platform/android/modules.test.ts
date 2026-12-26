import { afterEach, describe, expect, test, vi } from 'vitest'
import { hasNativeAudioTranscoder, nativeConcatAndCompress, nativeRemuxVbrMp3 } from './audio.ts'
import { requestBackgroundNotificationPermission, resetNotifyStateForTest, showNativeNotification } from './notify.ts'
import { hasNativePlayer, nativePlayer } from './player.ts'
import { hasNativeAiQueue, nativeAiQueue } from './requests.ts'
import { hasNativeTransfer, nativeTransfer } from './transfer.ts'
import { mirrorNativeSecret, mirrorNativeSession, removeNativeSecret, removeNativeSession } from './vault.ts'

function stubAndroidPlugins(plugins: Record<string, unknown>) {
  vi.stubGlobal('window', {
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: plugins,
    },
  })
}

afterEach(() => {
  resetNotifyStateForTest()
  vi.unstubAllGlobals()
})

describe('安卓原生后台模块前端桥接', () => {
  test('通知权限仅首次弹窗申请，后续改为静默检查', async () => {
    const requestPermission = vi.fn().mockResolvedValue({ granted: true })
    const checkPermission = vi.fn().mockResolvedValue({ granted: true })
    const showResult = vi.fn().mockResolvedValue({ ok: true })
    stubAndroidPlugins({ YuiBookNotify: { requestPermission, checkPermission, showResult, cancel: vi.fn() } })

    expect(await requestBackgroundNotificationPermission()).toBe(true)
    expect(await requestBackgroundNotificationPermission()).toBe(true)
    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(checkPermission).toHaveBeenCalledTimes(1)

    await showNativeNotification('dl-1', '夢十夜', 'Download complete')
    expect(showResult).toHaveBeenCalledWith({ tag: 'dl-1', title: '夢十夜', body: 'Download complete' })
  })

  test('凭据按空间单向镜像到 Android Keystore 且可等待完成', async () => {
    const putSecret = vi.fn().mockResolvedValue({ ok: true, version: 1 })
    const removeSecret = vi.fn().mockResolvedValue({ ok: true })
    const putSession = vi.fn().mockResolvedValue({ ok: true, version: 2 })
    const removeSession = vi.fn().mockResolvedValue({ ok: true })
    stubAndroidPlugins({ YuiBookVault: { putSecret, removeSecret, putSession, removeSession } })

    await mirrorNativeSecret('s1', 'openrouter', 'sk-test')
    await removeNativeSecret('s1', 'openrouter')
    await mirrorNativeSession('s1', 'https://sync.example.com', 'acc-1', 'tok-1')
    await removeNativeSession('s1', 'https://sync.example.com')

    expect(putSecret).toHaveBeenCalledWith({ space: 's1', service: 'openrouter', secret: 'sk-test' })
    expect(removeSecret).toHaveBeenCalledWith({ space: 's1', service: 'openrouter' })
    expect(putSession).toHaveBeenCalledWith({ space: 's1', server: 'https://sync.example.com', accountId: 'acc-1', token: 'tok-1' })
    expect(removeSession).toHaveBeenCalledWith({ space: 's1', server: 'https://sync.example.com' })
  })

  test('原生播放器桥接兼容同步 addListener 并传递空间与控制指令', async () => {
    let cb: ((s: unknown) => void) | undefined
    const remove = vi.fn()
    const load = vi.fn().mockResolvedValue({ ok: true })
    const play = vi.fn().mockResolvedValue({ ok: true })
    const getPendingProgress = vi.fn().mockResolvedValue({ has: true, space: 's1', bookId: 'yume', sentenceIndex: 3, updatedAt: 1000 })
    stubAndroidPlugins({
      YuiBookPlayer: {
        load,
        stageLocalAudio: vi.fn().mockResolvedValue({ uri: 'file:///staged.mp3' }),
        play,
        pause: vi.fn().mockResolvedValue({ ok: true }),
        seek: vi.fn().mockResolvedValue({ ok: true }),
        playOnly: vi.fn().mockResolvedValue({ ok: true }),
        setSpeed: vi.fn().mockResolvedValue({ ok: true }),
        setRepeat: vi.fn().mockResolvedValue({ ok: true }),
        setGap: vi.fn().mockResolvedValue({ ok: true }),
        getState: vi.fn(),
        getPendingProgress,
        clearPendingProgress: vi.fn().mockResolvedValue({ ok: true }),
        addListener: vi.fn().mockImplementation((_ev, fn) => {
          cb = fn
          return { remove }
        }),
      },
    })

    expect(hasNativePlayer()).toBe(true)
    const received = vi.fn()
    const off = nativePlayer.onChange(received)
    await Promise.resolve()

    cb?.({ bookId: 'yume', sentenceIndex: 1, playing: true })
    expect(received).toHaveBeenCalledWith({ bookId: 'yume', sentenceIndex: 1, playing: true })

    await nativePlayer.load({ space: 's1', books: [], sentences: [], startAt: { sentence: 0, offset: 0 } })
    await nativePlayer.play()
    expect(await nativePlayer.getPendingProgress('s1')).toMatchObject({ bookId: 'yume', sentenceIndex: 3 })

    off()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  test('原生音频压缩、受限句柄传输与白名单 AI 队列桥接正常工作', async () => {
    const concatAndCompress = vi.fn().mockResolvedValue({ outputPath: '/a.m4a', sizeBytes: 1200, durationMs: 1000, mimeType: 'audio/mp4' })
    const remuxVbrMp3 = vi.fn().mockResolvedValue({ outputPath: '/b.m4a', sizeBytes: 2400, durationMs: 2000, mimeType: 'audio/mp4' })
    const enqueueDownload = vi.fn().mockResolvedValue({ ok: true, jobId: 'dl-1', handle: 'a.mp3' })
    const enqueueBatch = vi.fn().mockResolvedValue({ ok: true, jobId: 'ai-1', total: 1 })
    const requestPermission = vi.fn().mockResolvedValue({ granted: true })
    const checkPermission = vi.fn().mockResolvedValue({ granted: true })

    stubAndroidPlugins({
      YuiBookNotify: { requestPermission, checkPermission, showResult: vi.fn(), cancel: vi.fn() },
      YuiBookAudio: { concatAndCompress, remuxVbrMp3 },
      YuiBookTransfer: {
        enqueueDownload,
        enqueueUpload: vi.fn(),
        cancel: vi.fn(),
        pauseSpace: vi.fn(),
        listJobs: vi.fn().mockResolvedValue({ jobs: [] }),
        listUnacked: vi.fn().mockResolvedValue({ jobs: [] }),
        ack: vi.fn().mockResolvedValue({ ok: true }),
        addListener: vi.fn().mockReturnValue({ remove: vi.fn() }),
      },
      YuiBookAiQueue: {
        enqueueBatch,
        pause: vi.fn(),
        pauseSpace: vi.fn(),
        resume: vi.fn(),
        cancel: vi.fn(),
        getStatus: vi.fn(),
        listUnacked: vi.fn().mockResolvedValue({ jobs: [] }),
        ack: vi.fn().mockResolvedValue({ ok: true }),
        readResult: vi.fn(),
        dropBatch: vi.fn(),
        addListener: vi.fn().mockReturnValue({ remove: vi.fn() }),
      },
    })

    expect(hasNativeAudioTranscoder()).toBe(true)
    expect(hasNativeTransfer()).toBe(true)
    expect(hasNativeAiQueue()).toBe(true)

    expect(await nativeConcatAndCompress({ inputPaths: ['/1.wav'] })).toMatchObject({ outputPath: '/a.m4a' })
    expect(await nativeRemuxVbrMp3('/vbr.mp3')).toMatchObject({ outputPath: '/b.m4a' })
    expect(await nativeTransfer.enqueueDownload({ space: 's1', jobId: 'dl-1', bookId: 'yume', title: '夢十夜', server: 'https://sync.example.com', remotePath: 'books/yume/a.mp3', totalBytes: 100 })).toMatchObject({ ok: true })
    expect(await nativeAiQueue.enqueueBatch({ space: 's1', jobId: 'ai-1', kind: 'explain', bookId: 'yume', title: '夢十夜', items: [{ itemId: 's1', service: 'openrouter', operation: 'chat', body: '{}' }] })).toMatchObject({ ok: true, total: 1 })
  })
})
