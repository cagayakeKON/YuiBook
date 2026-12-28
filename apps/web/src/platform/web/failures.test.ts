import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { fadeView } from '../../navigation.ts'
import { createAudio, soundWave } from './audio.ts'
import { stayAwake } from './awake.ts'
import { fitImage, keepStorage, shortOf } from './files.ts'

vi.mock('../index.ts', () => ({ prefersReducedMotion: () => false }))
const denied = () => {
  throw new Error('private')
}
beforeEach(() => diagnostics.open(''))
afterEach(() => {
  vi.unstubAllGlobals()
})
it('浏览器同步拒绝容量和持久化查询时仍可工作', async () => {
  vi.stubGlobal('navigator', { storage: { estimate: denied, persist: denied } })
  expect(await shortOf(200)).toBe(0)
  keepStorage()
  expect(diagnostics.export()).toContain('app.capability')
  expect(diagnostics.notices.getState()).toEqual([])
})
it('恢复播放失败通知已有的中断处理', async () => {
  vi.stubGlobal(
    'Audio',
    class extends EventTarget {
      paused = true
      play() {
        return Promise.reject(new Error('blocked'))
      }
    },
  )
  const audio = createAudio()
  const fail = vi.fn()
  audio.onBroken(fail)
  audio.resume()
  await vi.waitFor(() => expect(fail).toHaveBeenCalledTimes(1), { timeout: 250 })
  expect(diagnostics.notices.getState()).toEqual([])
})
it('两个采样率都不能初始化时回退到无波形', async () => {
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      constructor() {
        denied()
      }
    },
  )
  expect(await soundWave(new Blob())).toBeNull()
  expect(diagnostics.export()).toContain('app.capability')
})
it('画布转文件出错时保留原图并关闭位图', async () => {
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', async () => ({ width: 20, height: 20, close }))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null, toBlob: denied }) })
  const file = new Blob(['test'])
  expect(await fitImage(file, 10)).toBe(file)
  expect(close).toHaveBeenCalledOnce()
  expect(diagnostics.export()).toContain('reader.image')
})
it('保持唤醒被拒绝时有诊断记录且不干扰阅读', async () => {
  vi.stubGlobal('navigator', { wakeLock: { request: async () => denied() } })
  vi.stubGlobal('document', new EventTarget())
  const release = stayAwake()
  await vi.waitFor(() => expect(diagnostics.export()).toContain('app.capability'), { timeout: 250 })
  release()
  expect(diagnostics.notices.getState()).toEqual([])
})
it('页面淡入淡出无法启动时仍更新一次并清除样式', async () => {
  const dataset = {}
  vi.stubGlobal('document', { documentElement: { dataset }, startViewTransition: denied })
  const update = vi.fn()
  fadeView(update)
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(dataset).toEqual({})
  expect(diagnostics.export()).toContain('app.transition')
})

it('播放错误传递同一个拒绝原因给播放器和统一日志', async () => {
  const cause = new DOMException('private', 'NotAllowedError')
  vi.stubGlobal(
    'Audio',
    class extends EventTarget {
      paused = true
      play() {
        return Promise.reject(cause)
      }
    },
  )
  const audio = createAudio()
  const listener = vi.fn((error?: unknown) => diagnostics.report({ area: 'player', level: 'error', code: 'playback.failed', message: 'blocked' }, error))
  audio.onBroken(listener)
  audio.resume()
  await vi.waitFor(() => expect(listener).toHaveBeenCalledWith(cause), { timeout: 300 })
  expect(JSON.parse(diagnostics.export()).events).toHaveLength(1)
  expect(diagnostics.notices.getState()).toMatchObject([{ message: 'blocked' }])
})

function refusedLocal(name = 'NotSupportedError') {
  const calls: string[] = []
  const sw = Object.assign(new EventTarget(), { controller: {} })
  vi.stubGlobal('navigator', { serviceWorker: sw, onLine: true })
  vi.stubGlobal('location', new URL('https://app.example.org/'))
  class Media extends EventTarget {
    readyState = 1
    src = ''
    currentTime = 0
    playbackRate = 1
    error: DOMException | null = null
    pause() {}
    async play() {
      calls.push(this.src)
      if (this.src.startsWith('/api/')) return
      this.error = new DOMException('test', name)
      this.dispatchEvent(new Event('error'))
      throw this.error
    }
  }
  const Audio = vi.fn(Media)
  vi.stubGlobal('Audio', Audio)
  const online = vi.fn(async () => '/api/files/listen/1/2')
  const player = createAudio(() => new Blob(['local']), online)
  return { calls, player, online, media: Audio.mock.instances[0] }
}

it('本机两次启动均失败后仅重试一次云端，保持句子起点和倍速', async () => {
  const { calls, player, online, media } = refusedLocal()
  const broken = vi.fn()
  player.onBroken(broken)
  await player.play('blob:a', 451, 1.25, { category: 'recording', isClip: true })
  expect(calls).toEqual(['blob:a', expect.stringMatching(/^\/__yuibook_audio\//), '/api/files/listen/1/2'])
  expect(online).toHaveBeenCalledOnce()
  expect(media).toMatchObject({ currentTime: 451, playbackRate: 1.25 })
  expect(broken).not.toHaveBeenCalled()
  expect(diagnostics.notices.getState()).toEqual([])
})

it.each(['权限拒绝', '朗读', '断网'])('%s 不自动取云端地址', async (scenario) => {
  const name = scenario === '权限拒绝' ? 'NotAllowedError' : 'NotSupportedError'
  const { player, calls, online } = refusedLocal(name)
  if (scenario === '断网') Object.assign(navigator, { onLine: false })
  await expect(player.play('blob:a', 1, 1, { category: scenario === '朗读' ? 'ai' : 'recording' })).rejects.toMatchObject({ name })
  expect(online).not.toHaveBeenCalled()
  expect(calls).toHaveLength(scenario === '断网' ? 2 : 1)
})

it.each(['暂停', '换书'])('取云端地址时%s，不会从旧地址开始播放', async (action) => {
  const { player, calls, online } = refusedLocal()
  const wait = Promise.withResolvers<string>()
  online.mockReturnValueOnce(wait.promise)
  const pending = player.play('blob:a', 1, 1, { category: 'recording' })
  await vi.waitFor(() => expect(online).toHaveBeenCalledOnce())
  if (action === '暂停') player.pause()
  else await player.play('/api/new', 0, 1)
  wait.resolve('/api/old')
  await pending
  expect(calls).not.toContain('/api/old')
})
