import { afterEach, describe, expect, test, vi } from 'vitest'
import { bindAndroidBackButton, bindReaderVolume, type CapacitorRuntime, isAndroidNative, saveAndroidText, saveNativeFile } from './bridge.ts'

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
  vi.unstubAllGlobals()
})

describe('安卓原生桥接', () => {
  test('仅转发当前会话的音量键，卸载时解除接管', async () => {
    const state = vi.fn().mockResolvedValue(undefined)
    const handled = vi.fn().mockResolvedValue(undefined)
    let emit: (event: { session: number; delta: number; ticket: number }) => void = () => undefined
    const remove = vi.fn()
    setWindow({
      getPlatform: () => 'android',
      Plugins: {
        YuiBook: {
          saveFile: vi.fn(),
          setReaderVolume: state,
          readerTurnHandled: handled,
          addListener: (_, listener) => {
            emit = listener
            return { remove }
          },
        },
      },
    })
    const turn = vi.fn()
    const binding = bindReaderVolume(71, turn)
    binding?.update(true)
    await Promise.resolve()
    emit({ ticket: 8, session: 70, delta: 1 })
    emit({ ticket: 8, session: 71, delta: -1 })
    binding?.update(false)
    emit({ ticket: 8, session: 71, delta: 1 })
    binding?.dispose()
    expect(handled).toHaveBeenCalledExactlyOnceWith({ session: 71, ticket: 8 })
    expect(turn.mock.calls).toEqual([[-1]])
    expect(state).toHaveBeenCalledWith({ session: 71, enabled: true })
    expect(state).toHaveBeenLastCalledWith({ session: 71, enabled: false })
    expect(remove).toHaveBeenCalledOnce()
  })

  test('普通浏览器环境下识别为非安卓原生壳', async () => {
    setWindow(undefined)
    expect(isAndroidNative()).toBe(false)
    expect(await saveNativeFile('a.txt', 'hello')).toBe(false)
  })

  test('安卓原生壳下可通过原生插件保存文本文件', async () => {
    const saveFile = vi.fn().mockResolvedValue({ saved: true, fileName: 'log.json', uri: 'content://downloads/1' })
    setWindow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        YuiBook: {
          saveFile,
          addListener: vi.fn().mockResolvedValue({ remove: vi.fn() }),
        },
      },
    })

    saveFile.mockResolvedValueOnce({ saved: true, downloaded: true, fileName: '雨 (1).lrc' })
    expect(await saveAndroidText('雨.lrc', '[00:01.00]雨')).toBe('Download/雨 (1).lrc')
    expect(saveFile).toHaveBeenCalledWith({ name: '雨.lrc', content: '[00:01.00]雨', mimeType: 'application/octet-stream' })
    saveFile.mockResolvedValueOnce({ saved: false })
    await expect(saveAndroidText('雨.lrc', '雨')).rejects.toThrow('app.download')
    saveFile.mockResolvedValueOnce({ cancelled: true })
    expect(await saveAndroidText('雨.lrc', '雨')).toBeUndefined()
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
})
