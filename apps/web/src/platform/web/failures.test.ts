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
  vi.restoreAllMocks()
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
  const loads: string[] = []
  const sw = Object.assign(new EventTarget(), { controller: {} })
  vi.stubGlobal('navigator', { serviceWorker: sw, onLine: true })
  vi.stubGlobal('location', new URL('https://app.example.org/'))
  class Media extends EventTarget {
    readyState = 0
    paused = true
    playbackRate = 1
    error: { code: number } | null = null
    seeks: number[] = []
    #src = ''
    #at = 0
    get src() {
      return this.#src
    }
    // 和浏览器一样：换地址就重新读，读不了的过一会儿才说
    set src(url: string) {
      this.#src = new URL(url, location.href).href
      this.error = null
      this.readyState = 0
      this.#at = 0
      loads.push(url)
      queueMicrotask(() => {
        if (this.#src !== new URL(url, location.href).href) return
        if (online.mock.calls.length && url.startsWith('/api/')) this.readyState = 1
        else this.error = { code: 4 }
        this.dispatchEvent(new Event(this.error ? 'error' : 'loadedmetadata'))
      })
    }
    get currentTime() {
      return this.#at
    }
    set currentTime(at: number) {
      this.#at = at
      this.seeks.push(at)
    }
    pause() {
      this.paused = true
    }
    async play() {
      calls.push(this.src.replace(location.origin, ''))
      await Promise.resolve()
      if (this.error) throw new DOMException('test', name)
      this.paused = false
    }
  }
  const Audio = vi.fn(Media)
  vi.stubGlobal('Audio', Audio)
  const online = vi.fn(async () => '/api/files/listen/1/2')
  const player = createAudio((url) => (url.startsWith('blob:') ? new Blob(['local']) : undefined), online)
  return { calls, loads, player, online, media: Audio.mock.instances[0] as Media }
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

const WORKER = expect.stringMatching(/^\/__yuibook_audio\//)
it('走得通的地址记住了，停下再播、跳到别的句子都不从头试', async () => {
  const { calls, loads, player, online, media } = refusedLocal()
  await player.play('blob:a', 451, 1, { category: 'recording' })
  expect(loads).toEqual(['blob:a', WORKER, '/api/files/listen/1/2'])
  for (const at of [451, 12]) {
    player.pause()
    calls.length = loads.length = 0
    await player.play('blob:a', at, 1, { category: 'recording' })
    expect(calls).toEqual(['/api/files/listen/1/2'])
    expect(loads).toEqual([])
    expect(media.currentTime).toBe(at)
  }
  expect(online).toHaveBeenCalledOnce()
})

it('停在哪里就从哪里接着放，不重新定位', async () => {
  const { player, media } = refusedLocal()
  await player.play('blob:a', 451, 1, { category: 'recording' })
  player.pause()
  media.seeks.length = 0
  await player.play('blob:a', 451.01, 1, { category: 'recording' })
  expect(media.seeks).toEqual([])
  await player.play('blob:a', 460, 1, { category: 'recording' })
  expect(media.seeks).toEqual([460])
})

it('记住的云端地址后来断网用不了，仍会回头试本机的', async () => {
  const { calls, player } = refusedLocal()
  await player.play('blob:a', 1, 1, { category: 'recording' })
  player.pause()
  calls.length = 0
  Object.assign(navigator, { onLine: false })
  await expect(player.play('blob:a', 1, 1, { category: 'recording' })).rejects.toMatchObject({ name: 'NotSupportedError' })
  expect(calls).toEqual(['blob:a', WORKER])
})

it('打开书时先找好走得通的地址，点播放时只试这一个', async () => {
  const { calls, loads, player } = refusedLocal()
  const broken = vi.fn()
  player.onBroken(broken)
  player.prepare?.('blob:a')
  await vi.waitFor(() => expect(loads).toEqual(['blob:a', WORKER, '/api/files/listen/1/2']))
  expect(calls).toEqual([])
  // 画面每次更新都会再叫一次，不能再读一遍
  player.prepare?.('blob:a')
  await player.play('blob:a', 451, 1, { category: 'recording' })
  expect(calls).toEqual(['/api/files/listen/1/2'])
  expect(loads).toHaveLength(3)
  expect(broken).not.toHaveBeenCalled()
  expect(diagnostics.notices.getState()).toEqual([])
})

it('还在找地址时就点了播放，从没试过的接着试', async () => {
  const { calls, player, online } = refusedLocal()
  const wait = Promise.withResolvers<string>()
  online.mockReturnValueOnce(wait.promise)
  player.prepare?.('blob:a')
  await vi.waitFor(() => expect(online).toHaveBeenCalledOnce())
  player.pause()
  await player.play('blob:a', 30, 1, { category: 'recording' })
  // 地址还要等，先用无声的占住点下去的这一拍
  expect(calls).toEqual([expect.stringMatching(/^data:audio/), '/api/files/listen/1/2'])
  wait.resolve('/api/late')
  await Promise.resolve()
  expect(calls).toHaveLength(2)
})

it('备到一半被无声的占住了，之后还能重新备', async () => {
  const { loads, player, media } = refusedLocal()
  player.prepare?.('blob:a')
  player.hold()
  media.pause()
  player.prepare?.('blob:a')
  await vi.waitFor(() => expect(loads.at(-1)).toBe('/api/files/listen/1/2'))
  expect(loads).toEqual(['blob:a', expect.stringMatching(/^data:audio/), 'blob:a', WORKER, '/api/files/listen/1/2'])
})

it('正在放别的声音时，打开书不会打断它', async () => {
  const { loads, player, online } = refusedLocal()
  await online()
  await player.play('/api/other', 0, 1)
  player.prepare?.('blob:a')
  expect(loads).toEqual(['/api/other'])
})

it('等了很久才出声时，日志记下等了多少毫秒', async () => {
  const { player, online } = refusedLocal()
  await online()
  const now = vi.spyOn(performance, 'now').mockReturnValueOnce(1000)
  now.mockReturnValue(6200)
  await player.play('/api/one', 0, 1)
  now.mockRestore()
  await player.play('/api/one', 9, 1)
  expect(JSON.parse(diagnostics.export()).events.filter((e: { code: string }) => e.code === 'playback.slow')).toMatchObject([{ area: 'player', ms: 5200 }])
  expect(diagnostics.notices.getState()).toEqual([])
})

/** 本机的两个地址都放不了，只放得了切出来的小段。录音一共 total 秒 */
function inPieces({ total = 2000, cuttable = true } = {}) {
  const made: string[] = []
  const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    made.push(`blob:piece${made.length + 1}`)
    return made.at(-1) as string
  })
  vi.stubGlobal('navigator', { serviceWorker: Object.assign(new EventTarget(), { controller: {} }), onLine: false })
  vi.stubGlobal('location', new URL('https://app.example.org/'))
  const loads: string[] = []
  class Media extends EventTarget {
    readyState = 0
    paused = true
    ended = false
    playbackRate = 1
    currentTime = 0
    error: { code: number } | null = null
    #src = ''
    get src() {
      return this.#src
    }
    set src(url: string) {
      this.#src = new URL(url, location.href).href
      loads.push(url)
      const ok = made.includes(url) || url.startsWith('/api/')
      Object.assign(this, { error: ok ? null : { code: 4 }, readyState: ok ? 1 : 0, currentTime: 0, paused: true, ended: false })
      queueMicrotask(() => this.dispatchEvent(new Event(ok ? 'loadedmetadata' : 'error')))
    }
    pause() {
      this.paused = true
    }
    async play() {
      await Promise.resolve()
      if (this.error) throw new DOMException('test', 'NotSupportedError')
      Object.assign(this, { paused: false, ended: false })
    }
    /** 放到这个文件的第几秒 */
    reach(at: number, over = false) {
      Object.assign(this, { currentTime: at, ended: over, ...(over && { paused: true }) })
      this.dispatchEvent(new Event('timeupdate'))
      if (over) this.dispatchEvent(new Event('ended'))
    }
  }
  const Audio = vi.fn(Media)
  vi.stubGlobal('Audio', Audio)
  const cut = vi.fn(async (from: number, to: number) => ({ sound: new Blob(['piece']), at: from, next: to < total ? to : null }))
  const open = vi.fn(async () => {
    if (!cuttable) throw new Error('align.format')
    return { cut }
  })
  const online = vi.fn(async () => '/api/files/listen/1/2')
  const player = createAudio((url) => (url === 'blob:a' ? new Blob(['local']) : undefined), online, open)
  const play = (from: number) => player.play('blob:a', from, 1.25, { category: 'recording' })
  return { player, play, loads, cut, online, revoked, media: Audio.mock.instances[0] as Media }
}

it('整份录音放不了时，断着网也能从本机切一小段来放，时间仍是整份录音的', async () => {
  const { player, play, loads, cut, online, media } = inPieces()
  await play(1000)
  expect(loads).toEqual(['blob:a', WORKER, 'blob:piece1'])
  expect(cut).toHaveBeenCalledExactlyOnceWith(880, 1600, true)
  expect(media).toMatchObject({ currentTime: 120, playbackRate: 1.25, paused: false })
  expect(player.time()).toBe(1000)
  // 附近的句子都在这一段里，不用重新切
  await play(900)
  player.seek(950)
  expect(player.time()).toBe(950)
  expect([cut.mock.calls.length, loads.length]).toEqual([1, 3])
  expect(online).not.toHaveBeenCalled()
})

it('一段快放完时切好下一段，接着放，时间不倒退，全部放完才算完', async () => {
  const { player, play, loads, cut, media, revoked } = inPieces()
  await play(1000)
  media.reach(600)
  expect(cut).toHaveBeenCalledOnce()
  media.reach(670)
  media.reach(680)
  await vi.waitFor(() => expect(cut).toHaveBeenCalledTimes(2))
  const seen: number[] = []
  player.onTime(() => seen.push(player.time()))
  media.reach(720, true)
  expect([player.ended(), player.time()]).toEqual([false, 1600])
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(loads.at(-1)).toBe('blob:piece2')
  expect(media).toMatchObject({ currentTime: 120, playbackRate: 1.25 })
  expect(player.time()).toBe(1600)
  expect(seen).toEqual([1600])
  expect(revoked).toHaveBeenCalledWith('blob:piece1')
  media.reach(520, true)
  expect([player.ended(), player.time()]).toEqual([true, 2000])
  expect(cut).toHaveBeenCalledTimes(2)
})

it('提前切下一段没切成，只记一次，放到那里再切一次', async () => {
  const { player, play, cut, media } = inPieces()
  await play(1000)
  cut.mockRejectedValueOnce(new DOMException('private', 'NotReadableError'))
  for (const at of [670, 680, 690]) {
    media.reach(at)
    await new Promise((resolve) => setTimeout(resolve))
  }
  expect(cut).toHaveBeenCalledTimes(2)
  media.reach(720, true)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect([cut.mock.calls.length, player.time()]).toEqual([3, 1600])
  expect(diagnostics.notices.getState()).toEqual([])
})

it('换到下一段的时候暂停，再继续是从停下的地方，不从头', async () => {
  const { player, play, media } = inPieces()
  await play(1000)
  media.reach(720, true)
  player.pause()
  await new Promise((resolve) => setTimeout(resolve))
  expect(media.paused).toBe(true)
  expect(player.time()).toBe(1600)
  player.resume()
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(player.time()).toBe(1600)
  expect(media.currentTime).toBe(120)
})

it('跳到很远的地方就重新切，旧的那段放掉', async () => {
  const { player, play, cut, revoked } = inPieces()
  await play(1000)
  await play(30)
  expect(cut).toHaveBeenLastCalledWith(0, 630, true)
  expect(player.time()).toBe(30)
  expect(revoked).toHaveBeenCalledWith('blob:piece1')
})

it('打开书时按读到的地方切好，点播放时不用再切', async () => {
  const { player, play, loads, cut, media } = inPieces()
  player.prepare?.('blob:a', 1000)
  await vi.waitFor(() => expect(media.currentTime).toBe(120))
  expect(media.paused).toBe(true)
  loads.length = 0
  await play(1000)
  expect([loads, cut.mock.calls.length]).toEqual([[], 1])
})

it('切不开的录音，联着网才改放云端', async () => {
  const { play, loads, online } = inPieces({ cuttable: false })
  await expect(play(1000)).rejects.toMatchObject({ name: 'NotSupportedError' })
  expect(online).not.toHaveBeenCalled()
  Object.assign(navigator, { onLine: true })
  await play(1000)
  expect(loads.at(-1)).toBe('/api/files/listen/1/2')
})
