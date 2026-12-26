import { afterEach, describe, expect, test, vi } from 'vitest'
import { bindAndroidBackButton, type CapacitorRuntime, isAndroidNative, nativeOnVoices, nativeSilence, nativeSpeak, nativeVoiceName, resetAndroidBridgeForTest, type SpeechEventPayload, saveNativeFile } from './bridge.ts'

function setWindow(cap?: CapacitorRuntime, pathname = '/', layers = 0) {
  const back = vi.fn()
  const win = {
    Capacitor: cap,
    location: { pathname, search: '', hash: '' },
    history: { state: layers ? { layers } : {}, back },
  }
  vi.stubGlobal('window', win)
  return { win, back }
}

afterEach(() => {
  resetAndroidBridgeForTest()
  vi.unstubAllGlobals()
})

describe('安卓原生桥接', () => {
  test('普通浏览器环境下识别为非安卓原生壳', async () => {
    setWindow(undefined)
    expect(isAndroidNative()).toBe(false)
    expect(await saveNativeFile('a.txt', 'hello')).toBe(false)
    expect(nativeVoiceName('ja')).toBeNull()
  })

  test('安卓原生壳下可通过原生插件保存文本文件', async () => {
    const saveFile = vi.fn().mockResolvedValue({ saved: true, fileName: 'log.json', uri: 'content://downloads/1' })
    setWindow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        YuiBook: {
          saveFile,
          getVoices: vi.fn().mockResolvedValue({ ready: true, voices: [] }),
          speak: vi.fn().mockResolvedValue({ started: false }),
          stopSpeech: vi.fn().mockResolvedValue(undefined),
          addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
        },
      },
    })

    expect(isAndroidNative()).toBe(true)
    expect(await saveNativeFile('log.json', '{"ok":true}', 'application/json')).toBe(true)
    expect(saveFile).toHaveBeenCalledWith({ name: 'log.json', content: '{"ok":true}', mimeType: 'application/json' })
  })

  test('返回键在有弹层或非根路径时后退，根路径无弹层时退到后台', async () => {
    let onBack: ((e: { canGoBack: boolean }) => void) | undefined
    const minimizeApp = vi.fn().mockResolvedValue(undefined)
    const remove = vi.fn().mockResolvedValue(undefined)
    const { win, back } = setWindow(
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          App: {
            // 模拟 Capacitor 原生运行时：addListener 同步返回 handle（无 .then）
            addListener: vi.fn().mockImplementation((_name, fn) => {
              onBack = fn
              return { remove }
            }),
            minimizeApp,
          },
        },
      },
      '/read/yume',
      0,
    )

    const dispose = bindAndroidBackButton()
    await Promise.resolve()

    onBack?.({ canGoBack: true })
    expect(back).toHaveBeenCalledTimes(1)
    expect(minimizeApp).not.toHaveBeenCalled()

    win.location.pathname = '/'
    win.history.state = { layers: 1 }
    onBack?.({ canGoBack: false })
    expect(back).toHaveBeenCalledTimes(2)

    win.history.state = {}
    onBack?.({ canGoBack: false })
    expect(minimizeApp).toHaveBeenCalledTimes(1)

    dispose()
    expect(remove).toHaveBeenCalledTimes(1)
  })

  test('原生 TTS 正确分发语音名单、开始、结束与停止事件', async () => {
    let onSpeech: ((e: SpeechEventPayload) => void) | undefined
    let onVoicesChanged: ((e: { ready: boolean }) => void) | undefined
    const stopSpeech = vi.fn().mockResolvedValue(undefined)
    setWindow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        YuiBook: {
          saveFile: vi.fn(),
          getVoices: vi.fn().mockResolvedValue({ ready: true, voices: [{ name: 'ja-JP-default', lang: 'ja-JP' }] }),
          speak: vi.fn().mockResolvedValue({ started: true, id: 'utt-1' }),
          stopSpeech,
          addListener: vi.fn().mockImplementation(async (name, fn) => {
            if (name === 'speechEvent') onSpeech = fn
            if (name === 'voicesChanged') onVoicesChanged = fn
            return { remove: vi.fn() }
          }),
        },
      },
    })

    const notify = vi.fn()
    const off = nativeOnVoices(notify)
    await Promise.resolve()
    await Promise.resolve()
    expect(nativeVoiceName('ja')).toBe('ja-JP-default')
    onVoicesChanged?.({ ready: true })
    await Promise.resolve()
    expect(notify).toHaveBeenCalled()

    const onStart = vi.fn()
    const onEnd = vi.fn()
    expect(nativeSpeak('こんにちは', 'ja', 1.0, { onStart, onEnd })).toBe(true)
    await Promise.resolve()

    onSpeech?.({ type: 'start', id: 'utt-1' })
    onSpeech?.({ type: 'end', id: 'utt-1' })
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledTimes(1)

    nativeSilence()
    expect(stopSpeech).toHaveBeenCalledTimes(1)
    off()
  })
})
