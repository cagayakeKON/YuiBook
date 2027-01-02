import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { NativePlaybackSyncState } from '../platform/index.ts'
import { type Aloud, type Clip, createPlayback, type PlaybackOptions, type Sound, type Track, usesVolumeKeys } from './playback.ts'

/** 假的播放器：时间由测试推着走 */
function fakeAudio() {
  let broken: (cause?: unknown) => void = () => undefined
  let native: (state: NativePlaybackSyncState) => void = () => undefined
  const s = { url: '', at: 0, playing: false, rate: 1, ended: false, blocked: false, away: false, held: 0, plays: 0 }
  return {
    s,
    hold: () => void s.held++,
    async play(url: string, from: number, rate: number) {
      if (s.blocked) throw new DOMException('', 'NotAllowedError')
      if (s.away) throw new DOMException('', 'NotSupportedError')
      Object.assign(s, { url, at: from, rate, playing: true, ended: false, plays: s.plays + 1 })
    },
    resume() {
      s.playing = true
    },
    pause() {
      s.playing = false
    },
    seek(at: number) {
      s.at = at
    },
    setRate(rate: number) {
      s.rate = rate
    },
    time: () => s.at,
    ended: () => s.ended,
    onTime: () => undefined,
    onNativeSync(listener: typeof native) {
      native = listener
      return () => {
        native = () => undefined
      }
    },
    sync: (state: NativePlaybackSyncState) => native(state),
    onBroken(listener: (cause?: unknown) => void) {
      broken = listener
    },
    break: (cause?: unknown) => broken(cause),
  }
}
const silent: Track = { lang: 'ja', count: 3, text: (i) => ['一', '二', '三'][i] ?? null, starts: [0, 2, 5], duration: 9 }
/** 每句的声音：[从几秒, 到几秒, 哪个文件, 时间是不是真的] */
const withSounds = (list: ([number, number, Sound['url']?, boolean?] | null)[], more: Partial<Track> = {}): Track => ({
  ...silent,
  count: list.length,
  text: (i) => `第${i + 1}句`,
  starts: list.map((x) => x?.[0] ?? 0),
  sound(i) {
    const x = list[i]
    return x ? { url: x[2] === undefined ? '/a.mp3' : x[2], from: x[0], to: x[1], timed: x[3] ?? true } : null
  },
  ...more,
})
const recorded = withSounds([
  [0, 2],
  [2, 5],
  [5, 9],
])

function setup(track: Track = recorded, aloud?: (clip: Clip, alone: boolean) => Aloud | Promise<Aloud>, config: { allowOutside?: () => boolean } = {}) {
  const audio = fakeAudio()
  const options: PlaybackOptions = { rate: 1, loop: false, gap: false }
  const spoken: string[] = []
  const heard: number[] = []
  const errors: string[] = []
  const causes: unknown[] = []
  const ahead: number[] = []
  const stuckActions: (() => void)[] = []
  let contextChanges = 0
  const player = createPlayback({
    audio,
    track: (id) => (id === 'book' ? track : null),
    options: () => options,
    ...(config.allowOutside ? { allowOutside: config.allowOutside } : {}),
    aloud:
      aloud ??
      ((clip) => {
        spoken.push(clip.text)
        return { url: '/test-ai.mp3', from: 0, to: 1 }
      }),
    ahead: (_, i) => void ahead.push(i),
    onSentence: (_, i) => heard.push(i),
    onError: (code, cause?: unknown) => {
      errors.push(code)
      causes.push(cause)
    },
    onStuck: (_, i, code, goOn) => {
      errors.push(`${i} ${code}`)
      stuckActions.push(goOn)
    },
    onContextChange: () => void contextChanges++,
  })
  /** 录音走到第几秒 */
  const reach = async (at: number) => {
    audio.s.at = at
    await vi.advanceTimersByTimeAsync(100)
  }
  return { player, audio, options, spoken, heard, errors, reach, ahead, causes, stuckActions, contextChanges: () => contextChanges }
}
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
test('引擎异常 朗读准备意外拒绝后清空等待状态并提示一次', async () => {
  const { player, errors } = setup(silent, async () => {
    throw new Error('private-detail')
  })
  player.playBook('book', 0)
  await vi.advanceTimersByTimeAsync(1)
  expect(errors).toEqual(['player.away'])
  expect(player.getState()).toMatchObject({ making: false, playing: false })
})
test('引擎异常 读入下一章失败会停止并告知一次', async () => {
  const { player, errors } = setup({
    ...silent,
    text: () => null,
    load: async () => {
      throw new Error('disk')
    },
  })
  player.playBook('book', 0)
  await vi.advanceTimersByTimeAsync(1)
  expect(errors).toEqual(['player.away'])
  expect(player.getState().playing).toBe(false)
})

test('短音、等待生成和句间停顿都保留调音量，暂停或播完立即放行', async () => {
  const { player, reach, options } = setup()
  const volume = () => usesVolumeKeys(player.getState())
  expect(volume()).toBe(false)
  player.playClip({ text: '二', lang: 'ja', bookId: 'book', index: 1 })
  expect(volume()).toBe(true)
  await reach(5)
  expect(volume()).toBe(false)
  options.gap = true
  player.playBook('book', 0)
  await reach(2)
  expect(player.getState().waiting).toBe(true)
  expect(volume()).toBe(true)
  player.stop()
  expect(volume()).toBe(false)
  const waiting = setup(silent, async () => ({ url: 'ai.wav', from: 0, to: 2 }))
  waiting.player.playBook('book', 0)
  expect(usesVolumeKeys(waiting.player.getState())).toBe(true)
  waiting.player.stop()
  await waiting.reach(1)
  expect(usesVolumeKeys(waiting.player.getState())).toBe(false)
  expect(waiting.audio.s.plays).toBe(0)
})
describe('有录音', () => {
  const bookAudio: Track = { ...recorded, sound: (i) => (i < 2 ? { url: '/a.mp3', fileId: 'take-1', from: 2 * i, to: 2 * i + 2, timed: true } : null) }
  test('只有实际播出的录音通知对齐提示，播放失败、迟到的回调和合成朗读都不算', async () => {
    const { player, audio } = setup(bookAudio, () => ({ url: '/ai.mp3', fileId: 'speech', from: 0, to: 1 }))
    const started = vi.fn()
    const off = player.onRecordingStarted(started)
    audio.s.blocked = true
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(1)
    audio.s.blocked = false
    player.playBook('book', 1)
    player.stop()
    player.playBook('book', 2)
    await vi.advanceTimersByTimeAsync(1)
    expect(started).not.toHaveBeenCalled()
    player.playBook('book', 1)
    await vi.advanceTimersByTimeAsync(1)
    player.playClip({ bookId: 'book', index: 0, text: '一句', lang: 'ja' })
    await vi.advanceTimersByTimeAsync(1)
    off()
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(1)
    expect(started.mock.calls).toEqual([
      ['book', 'take-1'],
      ['book', 'take-1'],
    ])
  })
  test('原生播放器接受请求或仍在缓冲时不算播出，只有当前录音第一次出声才通知', async () => {
    const { player, audio } = setup(bookAudio)
    Object.assign(audio, { isNativeTimeline: true })
    const started = vi.fn()
    player.onRecordingStarted(started)
    const state = { bookId: 'book', sentenceIndex: 0, sentenceId: 's1', position: 0, playing: true, waitingGap: false, ended: false }
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(1)
    audio.sync({ ...state, playing: false, buffering: true })
    audio.sync({ ...state, waitingGap: true })
    audio.sync({ ...state, bookId: 'other' })
    audio.sync({ ...state, playing: false, error: 'failed' })
    audio.sync(state)
    expect(started).not.toHaveBeenCalled()
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(1)
    audio.sync({ ...state, playing: false, ended: true })
    audio.sync(state)
    expect(started).not.toHaveBeenCalled()
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(1)
    audio.sync(state)
    audio.sync(state)
    expect(started.mock.calls).toEqual([['book', 'take-1']])
  })
  test.each(['book', 'clip'])('取录音地址失败，%s 停下告知用户，不启动付费朗读', async (mode) => {
    const { player, errors, spoken } = setup(withSounds([[0, 1, Promise.reject(new Error('disk'))]]))
    if (mode === 'book') player.playBook('book', 0)
    else player.playClip({ bookId: 'book', index: 0, text: '一句', lang: 'ja' })
    await vi.advanceTimersByTimeAsync(1)
    expect(player.getState()).toMatchObject({ playing: false, clip: null, making: false })
    expect(errors).toEqual(['player.away'])
    expect(spoken).toEqual([])
  })
  test('换到下一句以后，旧地址失败不会中断新录音', async () => {
    const old = Promise.withResolvers<string>()
    const { player, errors, audio } = setup(
      withSounds([
        [0, 1, old.promise],
        [1, 2, 'ok.mp3'],
      ]),
    )
    player.playBook('book', 0)
    player.playBook('book', 1)
    old.reject(new Error('disk'))
    await vi.advanceTimersByTimeAsync(1)
    expect(errors).toEqual([])
    expect(audio.s).toMatchObject({ playing: true, url: 'ok.mp3' })
  })
  test('从点的那句开始，读到哪一句就记到哪一句，读完停下', async () => {
    const { player, audio, heard, reach } = setup()
    player.playBook('book', 1)
    await reach(2)
    expect(audio.s).toMatchObject({ url: '/a.mp3', playing: true })
    expect(player.getState()).toMatchObject({ playing: true, index: 1, bar: true })
    await reach(5)
    expect(player.getState().index).toBe(2)
    await reach(9)
    expect(player.getState().playing).toBe(false)
    expect(audio.s.playing).toBe(false)
    expect(heard).toEqual([1, 2])
  })
  test('听到一半，每句的时间变准了：声音不动，只改正读到哪一句', async () => {
    const times: [number, number][] = [
      [0, 2],
      [2, 5],
      [5, 9],
    ]
    const track = withSounds([])
    const { player, audio, heard, reach } = setup({ ...track, count: 3, sound: (i) => (times[i] ? { url: '/a.mp3', from: times[i][0], to: times[i][1], timed: true } : null) })
    player.follow()
    player.playBook('book', 0)
    await reach(1)
    player.follow()
    expect(player.getState().index).toBe(0)
    times.splice(0, 3, [0, 0.2], [0.2, 0.8], [0.8, 9])
    player.follow()
    expect(player.getState()).toMatchObject({ index: 2, playing: true })
    expect(audio.s.at).toBe(1)
    expect(heard).toEqual([0, 2])
  })
  test('只听一句时，读完就停，不记进度，也不出现播放条', async () => {
    const { player, heard, reach } = setup()
    player.playBook('book', 0, { one: true })
    await reach(2)
    expect(player.getState()).toMatchObject({ playing: false, index: 0, bar: false })
    expect(heard).toEqual([])
  })
  test('单句循环时，回到这一句的开头', async () => {
    const { player, audio, options, reach } = setup()
    options.loop = true
    player.playBook('book', 1)
    await reach(5)
    expect(audio.s.at).toBe(2)
    expect(player.getState()).toMatchObject({ playing: true, index: 1 })
  })
  test.each([1, 1.5, 2])('%s 倍速时，一句放到结尾准时停，不会多放到下一句', async (rate) => {
    const { player, audio, options } = setup()
    options.rate = rate
    player.playBook('book', 0, { one: true })
    await vi.advanceTimersByTimeAsync(0)
    // 播放器自己往前走，比查看的间隔走得细
    const began = Date.now()
    audio.s.at = 0.013
    const moving = setInterval(() => {
      if (audio.s.playing) audio.s.at = 0.013 + ((Date.now() - began) / 1000) * rate
    }, 1)
    await vi.advanceTimersByTimeAsync(3000)
    clearInterval(moving)
    expect(audio.s.playing).toBe(false)
    expect(audio.s.at).toBeGreaterThanOrEqual(2 - 0.03)
    expect(audio.s.at).toBeLessThan(2 - 0.02)
  })
  test('跟读时，读完一句停一停，再读下一句', async () => {
    const { player, audio, options, reach } = setup()
    options.gap = true
    player.playBook('book', 0)
    await reach(2)
    expect(player.getState()).toMatchObject({ waiting: true, index: 0 })
    expect(audio.s.playing).toBe(false)
    // 停的时间比这一句稍长：2 秒 × 1.1 + 0.5
    await vi.advanceTimersByTimeAsync(2700)
    expect(player.getState()).toMatchObject({ waiting: false, index: 1, playing: true })
    expect(audio.s.playing).toBe(true)
  })
  test('等着跟读时停下来，过一会儿也不会自己又响', async () => {
    const { player, options, reach } = setup()
    options.gap = true
    player.playBook('book', 0)
    await reach(2)
    player.stop()
    await vi.advanceTimersByTimeAsync(9000)
    expect(player.getState()).toMatchObject({ playing: false, waiting: false, index: 0 })
  })
  test('浏览器不让放声音时，停下来并说明', async () => {
    const { player, audio, errors } = setup()
    audio.s.blocked = true
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(errors).toEqual(['player.blocked'])
    expect(player.getState().playing).toBe(false)
  })
  test.each(['/api/files/listen/me/3', 'https://sync.example.com/api/files/listen/me/3'])('录音还在云端、拿不到：说的是拿不到，不是“再点一次”；放到一半断了也停下来说（%s）', async (url) => {
    const { player, audio, errors } = setup(
      withSounds([
        [0, 2, url],
        [2, 5, url],
      ]),
    )
    audio.s.away = true
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(errors).toEqual(['player.away'])
    audio.s.away = false
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(player.getState().playing).toBe(true)
    audio.break()
    expect(player.getState().playing).toBe(false)
    expect(errors).toEqual(['player.away', 'player.away'])
    // 没有在放的时候出的错不用说
    audio.break()
    expect(errors).toHaveLength(2)
    // 是浏览器不让出声的，照常说再点一次
    audio.s.blocked = true
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(errors.at(-1)).toBe('player.blocked')
  })
  test('录音还在从本机取的时候又点了别的句子，只播后点的', async () => {
    const later: { done: (url: string) => void } = { done: () => undefined }
    const url = new Promise<string>((done) => (later.done = done))
    const { player, audio } = setup(
      withSounds([
        [0, 2, url],
        [2, 5, url],
        [5, 9, url],
      ]),
    )
    player.playBook('book', 0)
    player.playBook('book', 2)
    later.done('/late.mp3')
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.s).toMatchObject({ url: '/late.mp3', at: 5 })
  })
  test('现在读到第几秒：不会跑出这一句', async () => {
    const { player, audio, reach } = setup()
    expect(player.time()).toBe(0)
    player.playBook('book', 1)
    await reach(3)
    expect(player.time()).toBe(3)
    audio.s.at = 8
    expect(player.time()).toBe(5)
    player.stop()
    expect(player.time()).toBe(5)
  })
  test('迷你播放条从缓存片段偏移继续，换书后不沿用', async () => {
    const { player, audio, reach } = setup(silent, () => ({ url: 'cached', from: 10, to: 14 }))
    player.playBook('book', 1)
    await reach(11.25)
    player.stop()
    player.place('book', 0)
    player.playClip({ text: 'sample', lang: 'en' })
    player.stop()
    player.toggle()
    expect(audio.s.at).toBeCloseTo(11.25)
    player.stop()
    player.place('other', 0)
    expect(player.pausedIndex('other')).toBe(-1)
  })
  test.each([false, true])('连续定位后暂停，冻结时间并从最后一次定位的实际偏移继续（原生时间线 %s）', async (isNativeTimeline) => {
    const { player, audio, reach } = setup()
    Object.assign(audio, { isNativeTimeline })
    player.playBook('book', 0)
    player.playBook('book', 2)
    player.playBook('book', 1)
    await reach(3.4)
    player.stop()
    player.place('book', 0)
    await vi.advanceTimersByTimeAsync(1200)
    expect(player.time()).toBeCloseTo(3.4)
    player.resume()
    expect(player.time()).toBeCloseTo(3.4)
    if (isNativeTimeline) {
      audio.sync({ bookId: 'book', sentenceId: null, sentenceIndex: 0, position: 0, playing: false, waitingGap: false, ended: false, pauseReason: 'user' })
      expect(player.getState().playing).toBe(true)
    }
    player.stop()
    player.resume()
    expect(player.time()).toBeCloseTo(3.4)
    await vi.advanceTimersByTimeAsync(1)
    expect(player.time()).toBeCloseTo(3.4)
    expect(audio.s.at).toBeCloseTo(3.4)
    expect(player.getState().index).toBe(1)
  })
})

describe('有的句子没有时间', () => {
  /** 第 2 句没有时间，第 4 句这一章录音里没有 */
  const partly = withSounds([[0, 5], [3, 5, '/a.mp3', false], [5, 9], null], { from: (i) => (i === 1 ? 0 : i) })
  test('连续播放时跳过，前一句读到下一句有时间的开始', async () => {
    const { player, heard, reach } = setup(partly)
    player.playBook('book', 0)
    await reach(4)
    expect(player.getState().index).toBe(0)
    await reach(5)
    expect(player.getState().index).toBe(2)
    await reach(9)
    // 录音读完就停，不接着用 AI 语音读版权页
    expect(player.getState().playing).toBe(false)
    expect(heard).toEqual([0, 2])
  })
  test('从没有时间的那句开始连续播放，就从前面最近的一句开始', async () => {
    const { player, audio, reach } = setup(partly)
    player.playBook('book', 1)
    await reach(0)
    expect(player.getState().index).toBe(0)
    expect(audio.s.at).toBe(0)
  })
  test('只听这一句时，放估计的那一段', async () => {
    const { player, audio, reach } = setup(partly)
    player.playBook('book', 1, { one: true })
    await reach(3)
    expect(audio.s).toMatchObject({ playing: true, at: 3 })
    await reach(5)
    expect(player.getState()).toMatchObject({ playing: false, index: 1 })
  })
  test('录音里没有的那一章，用 AI 语音读', async () => {
    const { player, audio, spoken } = setup(partly)
    player.playBook('book', 3)
    expect(spoken).toEqual(['第4句'])
    expect(audio.s.playing).toBe(true)
  })
  test('前一句、后一句也跳过没有时间的，到头了就停在头上', () => {
    const { player } = setup(partly)
    player.playBook('book', 0)
    player.step(1)
    expect(player.getState().index).toBe(2)
    player.step(1)
    expect(player.getState().index).toBe(2)
    player.step(-1)
    expect(player.getState().index).toBe(0)
    player.playBeside('nope', 0, 1)
    expect(player.getState().index).toBe(0)
  })
})

describe('录音里有一段原文没有的内容', () => {
  /** 第 1 句到 2 秒为止，第 2 句 62 秒才开始 */
  const drawn = withSounds([
    [0, 2],
    [62, 65],
  ])
  test('声音照常往下放，不标出句子，到了下一句再接上', async () => {
    const { player, audio, heard, reach } = setup(drawn)
    player.playBook('book', 0)
    await reach(2)
    expect(player.getState()).toMatchObject({ playing: true, aside: true, index: 0 })
    await reach(40)
    expect(audio.s.playing).toBe(true)
    expect(player.time()).toBe(40)
    expect(heard).toEqual([0])
    await reach(62)
    expect(player.getState()).toMatchObject({ playing: true, aside: false, index: 1 })
    expect(heard).toEqual([0, 1])
  })
  test('只听一句时，到这一句结束就停', async () => {
    const { player, reach } = setup(drawn)
    player.playBook('book', 0, { one: true })
    await reach(2)
    expect(player.getState()).toMatchObject({ playing: false, aside: false })
  })
  test('单句循环时不会放到那一段', async () => {
    const { player, audio, options, reach } = setup(drawn)
    options.loop = true
    player.playBook('book', 0)
    await reach(2)
    expect(player.getState()).toMatchObject({ aside: false, index: 0 })
    expect(audio.s.at).toBe(0)
  })
  test('放到一半，文件就完了，停下来', async () => {
    const { player, audio, reach } = setup(drawn)
    player.playBook('book', 0)
    await reach(2)
    audio.s.ended = true
    await reach(50)
    expect(player.getState()).toMatchObject({ playing: false, aside: false })
  })
})

test('每句在不同的文件里，读完一句换下一个文件，时间照整本算', async () => {
  const { player, audio, reach } = setup(
    withSounds(
      [
        [0, 2, '/1.mp3'],
        [0, 3, '/2.mp3'],
      ],
      { starts: [0, 2], duration: 5 },
    ),
  )
  player.playBook('book', 0)
  await reach(2)
  expect(audio.s).toMatchObject({ url: '/2.mp3', at: 0, playing: true })
  await reach(1)
  expect(player.getState().index).toBe(1)
  expect(player.time()).toBe(3)
})
test('录音文件找不到时原地停下，不自动付费切到 AI', async () => {
  const { player, spoken, errors } = setup(withSounds([[0, 2, Promise.resolve(null)]]))
  player.playBook('book', 0)
  await vi.advanceTimersByTimeAsync(10)
  expect(player.getState().playing).toBe(false)
  expect(errors).toEqual(['0 recording.missing'])
  player.playClip({ text: '一', lang: 'ja', bookId: 'book', index: 0 })
  await vi.advanceTimersByTimeAsync(10)
  expect(spoken).toEqual([])
  expect(errors).toHaveLength(2)
})
describe('按钮', () => {
  test('前一句、后一句，到头就停在头上', () => {
    const { player } = setup()
    player.playBook('book', 1)
    player.step(1)
    expect(player.getState().index).toBe(2)
    player.step(1)
    expect(player.getState().index).toBe(2)
    player.step(-9)
    expect(player.getState().index).toBe(0)
  })
  test('大按钮：正在读就停，停着就从这一句接着读', () => {
    const { player } = setup()
    player.place('book', 2)
    player.toggle()
    expect(player.getState()).toMatchObject({ playing: true, index: 2 })
    // 正在读的时候，画面换了位置也不影响
    player.place('book', 0)
    expect(player.getState().index).toBe(2)
    player.toggle()
    expect(player.getState().playing).toBe(false)
  })
  test('关掉播放条', () => {
    const { player } = setup()
    player.playBook('book', 0)
    player.dismiss()
    expect(player.getState()).toMatchObject({ playing: false, bar: false })
  })
  test('关掉以后，耳机上的播放不会让它又响起来', () => {
    const { player } = setup()
    player.place('book', 1)
    player.playBook('book', 1)
    player.dismiss()
    player.resume()
    player.toggle()
    expect(player.getState()).toMatchObject({ playing: false, bookId: null })
  })
  test('没有这本书时什么都不做', () => {
    const { player } = setup()
    player.playBook('nope', 0)
    player.toggle()
    player.step(1)
    expect(player.getState().playing).toBe(false)
    expect(player.time()).toBe(0)
  })
  test('有录音时换速度，不从头开始', async () => {
    const { player, audio, options, reach } = setup()
    player.playBook('book', 0)
    await reach(1)
    options.rate = 0.75
    player.refresh()
    expect(audio.s).toMatchObject({ rate: 0.75, at: 1 })
  })
})

describe('单独念一小段', () => {
  const line: Clip = { text: '二', lang: 'ja', bookId: 'book', index: 1 }
  const word: Clip = { text: '蜻蛉', lang: 'ja' }
  test('原句放录音里的那一段，放到这一句的末尾就停，后面不接别的', async () => {
    const { player, audio, spoken, reach } = setup()
    player.playClip(line)
    await reach(2)
    expect(audio.s).toMatchObject({ playing: true, at: 2 })
    expect(player.getState()).toMatchObject({ clip: line, sounding: true, playing: false, bar: false })
    await reach(5)
    expect(player.getState()).toMatchObject({ clip: null, sounding: false, playing: false, bar: false })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(audio.s).toMatchObject({ playing: false, plays: 1 })
    expect(spoken).toEqual([])
  })
  test('没有录音的词用 AI 语音，念完也停', async () => {
    const { player, audio, spoken, reach } = setup()
    player.playClip(word)
    await reach(0)
    expect(player.getState()).toMatchObject({ clip: word, sounding: true })
    await reach(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(player.getState()).toMatchObject({ clip: null, sounding: false, playing: false, bookId: null })
    expect([spoken, audio.s.plays]).toEqual([['蜻蛉'], 1])
  })
  test('一条接一条地点：只剩最后点的那一条，念完就停', async () => {
    const { player, audio, spoken, reach } = setup()
    player.playClip(line)
    await reach(3)
    player.playClip(word)
    expect(audio.s.url).toBe('/test-ai.mp3')
    expect(player.getState().clip).toBe(word)
    await reach(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(player.getState().clip).toBeNull()
    expect([spoken, audio.s.plays]).toEqual([['蜻蛉'], 2])
  })
  test('正在听书时念一个词：书停着，还留在播放条上，念完不会自己往下读；要接着听再按播放', async () => {
    const { player, reach, heard } = setup()
    player.playBook('book', 0)
    await reach(1)
    player.playClip(word)
    expect(player.getState()).toMatchObject({ playing: false, bar: true, bookId: 'book', index: 0 })
    await reach(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(player.getState()).toMatchObject({ clip: null, playing: false, bar: true, bookId: 'book', index: 0 })
    expect(heard).toEqual([0])
    player.playClip(word)
    player.toggle()
    expect(player.getState()).toMatchObject({ clip: null, playing: true, index: 0 })
  })
  test('念着一个词时，上一句、下一句走的是书；没有书时，这几个按钮和耳机上的播放都不会让词再响一遍', () => {
    const { player, spoken } = setup()
    player.playClip(word)
    player.step(1)
    player.toggle()
    player.resume()
    expect(player.getState()).toMatchObject({ clip: word, playing: false, bookId: null })
    expect(spoken).toEqual(['蜻蛉'])
    player.playBook('book', 0)
    player.playClip(word)
    player.step(1)
    expect(player.getState()).toMatchObject({ clip: null, playing: true, index: 1 })
  })
  test('试听一种声音也一样，记得是哪一个按钮在念', async () => {
    const { player, reach } = setup()
    player.playClip({ ...word, voice: 'Kore', sampleId: '' })
    expect(player.getState().clip).toMatchObject({ voice: 'Kore', sampleId: '' })
    await reach(1)
    expect(player.getState().clip).toBeNull()
  })
  test('没有声音能读时说明原因', () => {
    const { player, errors } = setup(silent, () => ({ error: 'openrouter.key' }))
    player.playClip(word)
    expect(errors).toEqual(['0 openrouter.key'])
    expect(player.getState().clip).toBeNull()
  })
})

describe('AI 朗读', () => {
  const later = () => {
    let give: (x: Aloud) => void = () => undefined
    const wait = new Promise<Aloud>((done) => {
      give = done
    })
    return { wait, give }
  }
  /** 每句一个文件，两秒长 */
  const files = ({ index }: Clip): Aloud => ({ url: `/s${index}.mp3`, from: 0, to: 2 })
  /** 三句在同一个文件里 */
  const joined = ({ index = 0 }: Clip): Aloud => ({ url: '/c1.mp3', from: index * 2, to: index * 2 + 2 })

  test('一句放完接着放下一句，读完停下；每放一句都往后做', async () => {
    const { player, audio, heard, reach, ahead, spoken } = setup(silent, files)
    player.playBook('book', 0)
    await reach(2)
    expect(audio.s).toMatchObject({ url: '/s1.mp3', at: 0, playing: true })
    await reach(2)
    await reach(2)
    expect(player.getState()).toMatchObject({ playing: false, index: 2 })
    expect([heard, ahead, spoken]).toEqual([[0, 1, 2], [0, 1, 2], []])
  })
  test('一章在同一个文件里：从头放到尾，中间不重新开始', async () => {
    const { player, audio, heard, reach } = setup(silent, joined)
    player.playBook('book', 0)
    for (const at of [2, 4]) await reach(at)
    expect(heard).toEqual([0, 1, 2])
    expect(audio.s.plays).toBe(1)
    await reach(6)
    expect(player.getState().playing).toBe(false)
  })
  test('还没有做好：先占住播放器，转圈，做好了再放', async () => {
    const { wait, give } = later()
    const { player, audio, reach } = setup(silent, () => wait)
    player.playBook('book', 0)
    expect(audio.s.held).toBe(1)
    expect(player.getState()).toMatchObject({ playing: true, making: true })
    expect(player.time()).toBe(0)
    give({ url: '/s0.mp3', from: 0, to: 2 })
    await reach(1)
    expect(player.getState()).toMatchObject({ playing: true, making: false })
    expect(audio.s.url).toBe('/s0.mp3')
  })
  test('等的时候按了停止，做好了也不出声', async () => {
    const { wait, give } = later()
    const { player, audio, reach } = setup(silent, () => wait)
    player.playBook('book', 0)
    player.stop()
    give({ url: '/s0.mp3', from: 0, to: 2 })
    await reach(1)
    expect(player.getState()).toMatchObject({ playing: false, making: false })
    expect(audio.s.plays).toBe(0)
  })
  test('离线停在原句，重试只播放原来的 AI 语音', async () => {
    let online = false
    const { player, audio, errors, stuckActions } = setup(silent, (c) => (online ? files(c) : { error: 'offline' }))
    player.playBook('book', 1)
    expect(errors).toEqual(['1 offline'])
    expect(player.getState()).toMatchObject({ playing: false, index: 1 })
    online = true
    stuckActions[0]?.()
    expect(audio.s.url).toBe('/s1.mp3')
  })
  test('用户不念了，停下，不说出错', () => {
    const { player, errors } = setup(silent, () => ({ error: null }))
    player.playBook('book', 0)
    expect(player.getState().playing).toBe(false)
    expect(errors).toEqual([])
  })
  test('没有字的句子停一下就过去，有字的下一句只用 AI 音频', async () => {
    const { player, audio, reach, heard } = setup(silent, (c) => (c.index === 0 ? 'quiet' : files(c)))
    player.playBook('book', 0)
    await vi.advanceTimersByTimeAsync(800)
    expect(audio.s.url).toBe('/s1.mp3')
    await reach(2)
    expect(heard).toEqual([0, 1, 2])
  })
  test('换速度直接变，不重新开始', async () => {
    const { player, audio, options, reach } = setup(silent, files)
    player.playBook('book', 0)
    await reach(1)
    options.rate = 1.5
    player.refresh()
    expect(audio.s).toMatchObject({ rate: 1.5, at: 1, plays: 1 })
  })
  test('单句循环、只听一句，不往后做', async () => {
    const { player, options, reach, ahead, heard } = setup(silent, files)
    options.loop = true
    player.playBook('book', 0)
    await reach(2)
    await reach(2)
    expect(heard).toEqual([0])
    player.playBook('book', 1, { one: true })
    await reach(2)
    expect(player.getState().playing).toBe(false)
    expect(ahead).toEqual([])
  })
  test('跟读：放完停下来，留出时间再接着放', async () => {
    const { player, audio, options, reach } = setup(silent, joined)
    options.gap = true
    player.playBook('book', 0)
    await reach(2)
    expect(player.getState()).toMatchObject({ waiting: true, index: 0 })
    expect(audio.s.playing).toBe(false)
    await vi.advanceTimersByTimeAsync(2800)
    expect(player.getState()).toMatchObject({ waiting: false, index: 1 })
    expect(audio.s.playing).toBe(true)
  })
  test('时间轴按念到这一句的几分之几来画', async () => {
    const { player, reach } = setup(silent, files)
    player.playBook('book', 1)
    await reach(1)
    expect(player.time()).toBeCloseTo(3.5)
  })
  test('录音里没有的一章用朗读，回到有录音的一章接着放录音', async () => {
    const { player, audio, reach, spoken } = setup(withSounds([null, null, [5, 9]]), files)
    player.playBook('book', 0)
    await reach(2)
    expect(audio.s.url).toBe('/s1.mp3')
    expect(spoken).toEqual([])
    player.playBook('book', 2)
    await reach(5)
    expect(audio.s.url).toBe('/a.mp3')
  })
  test('单独念一个词；换不了也不停在一半', async () => {
    const { player, audio, reach } = setup(silent, ({ text }) => ({ url: `/${text}.mp3`, from: 0, to: 1 }))
    player.playClip({ text: '雨', lang: 'ja' })
    await reach(1)
    expect(audio.s.url).toBe('/雨.mp3')
    expect(player.getState().clip).toBeNull()
  })
})

test('播放错误传递云端录音恢复失败的原始原因，权限拒绝不归为断网', async () => {
  const { player, audio, errors, causes } = setup(withSounds([[0, 2, '/api/audio']]))
  player.playBook('book', 0)
  await vi.advanceTimersByTimeAsync(10)
  const cause = new DOMException('private', 'NotAllowedError')
  audio.break(cause)
  expect(errors).toEqual(['player.blocked'])
  expect(causes).toEqual([cause])
})
test('播放错误传递读章失败的原始原因给统一入口', async () => {
  const cause = new Error('private')
  const { player, causes } = setup({
    ...silent,
    text: () => null,
    load: async () => {
      throw cause
    },
  })
  player.playBook('book', 0)
  await vi.advanceTimersByTimeAsync(10)
  expect(causes).toEqual([cause])
})

describe('离开阅读画面', () => {
  test('没有开后台播放：停下，放下这本书，晚到的声音也不会响', async () => {
    const late = Promise.withResolvers<string>()
    const { player, audio } = setup(withSounds([[0, 1, late.promise]]))
    player.place('book', 0)
    player.playBook('book', 0)
    player.leave('book', false)
    late.resolve('late.mp3')
    await vi.advanceTimersByTimeAsync(1)
    expect(audio.s.playing).toBe(false)
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
    player.resume()
    expect(player.getState().playing).toBe(false)
  })
  test('开着后台播放：声音不断，也不从头来；停着的也还在', async () => {
    const { player, audio, reach } = setup()
    player.place('book', 0)
    player.playBook('book', 0)
    await reach(1)
    player.leave('book', true)
    expect(audio.s).toMatchObject({ playing: true, at: 1, plays: 1 })
    expect(player.getState()).toMatchObject({ playing: true, bar: true, bookId: 'book' })
    // 又回到这本书，再出去
    player.place('book', 0)
    player.stop()
    player.leave('book', true)
    expect(player.getState()).toMatchObject({ playing: false, bar: true, bookId: 'book' })
    expect(audio.s.plays).toBe(1)
  })
  test('只听过一句、只是翻了翻，不算在听这本书', async () => {
    const { player, audio } = setup()
    player.place('book', 1)
    player.playBook('book', 1, { one: true })
    player.leave('book', true)
    expect(audio.s.playing).toBe(false)
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
  })
  test('正在念一个词时离开：那个词停下，这本书还停在播放条上', () => {
    const { player } = setup()
    player.place('book', 1)
    player.playBook('book', 1)
    player.playClip({ text: '蜻蛉', lang: 'ja' })
    expect(player.getState()).toMatchObject({ bar: true, clip: { text: '蜻蛉' } })
    player.leave('book', true)
    expect(player.getState()).toMatchObject({ clip: null, playing: false, bar: true, bookId: 'book', index: 1 })
    player.resume()
    expect(player.getState()).toMatchObject({ playing: true, index: 1 })
  })
  test('打开了另一本书，原来那本就听到这里，不会冒充新的这本', () => {
    const { player } = setup()
    player.playBook('book', 0)
    player.stop()
    player.place('other', 3)
    expect(player.getState()).toMatchObject({ bookId: 'other', bar: false })
    player.leave('other', true)
    expect(player.getState().bookId).toBeNull()
  })
  test('在外面念完最后一句，播放条收起来；还在书里时，控制条仍然停在这本书上', async () => {
    const { player, reach } = setup()
    player.playBook('book', 2)
    await reach(9)
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
    player.place('book', 2)
    player.playBook('book', 2)
    await reach(9)
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: 'book' })
  })
})

describe('真的在出声', () => {
  test('点了还在等声音时不算，响起来才算，停下、放完、放不出来就不算', async () => {
    const sound = Promise.withResolvers<Aloud>()
    const { player, audio, reach } = setup(silent, () => sound.promise)
    player.playClip({ text: '蜻蛉', lang: 'ja' })
    expect(player.getState()).toMatchObject({ making: true, sounding: false })
    sound.resolve({ url: 'w.mp3', from: 0, to: 1 })
    await vi.advanceTimersByTimeAsync(1)
    expect(player.getState()).toMatchObject({ making: false, sounding: true })
    await reach(1)
    expect(player.getState().sounding).toBe(false)
    audio.s.blocked = true
    player.playClip({ text: '蜻蛉', lang: 'ja' })
    await vi.advanceTimersByTimeAsync(1)
    expect(player.getState()).toMatchObject({ sounding: false, clip: null })
  })
  test('换词后上一次的迟到结果不能覆盖新词或重新占用音量键', async () => {
    const a = Promise.withResolvers<Aloud>()
    const { player, audio, reach } = setup(silent, (c) => (c.text === '一' ? a.promise : { url: 'two', from: 0, to: 1 }))
    player.playClip({ text: '一', lang: 'ja' })
    player.playClip({ text: '二', lang: 'ja' })
    a.resolve({ url: 'one', from: 0, to: 1 })
    await reach(0)
    expect(audio.s.url).toBe('two')
    expect(player.getState().sounding).toBe(true)
    await reach(1)
    expect(usesVolumeKeys(player.getState())).toBe(false)
  })
})

describe('后台播放策略与过时继续回调', () => {
  test('书架校对可在后台播放关闭时试听，按句结束且不推进阅读进度', async () => {
    const { player, audio, heard, reach } = setup(recorded, undefined, { allowOutside: () => false })
    player.playBook('book', 1, { one: true, correction: true })
    expect(player.getState()).toMatchObject({ playing: true, index: 1, one: true, bar: false })
    expect(audio.s.at).toBe(recorded.sound?.(1)?.from)
    await reach(recorded.sound?.(1)?.to ?? 0)
    expect(player.getState().playing).toBe(false)
    expect(heard).toEqual([])
    player.playBook('book', 1)
    expect(player.getState().playing).toBe(false)
  })
  test('后台播放关闭时，离开书或切书立即作废停顿继续回调，且书架上不能启动整书播放', () => {
    let background = false
    let online = false
    const { player, stuckActions, spoken, contextChanges } = setup(silent, () => (online || background ? { url: 'ai', from: 0, to: 3 } : { error: 'offline' }), { allowOutside: () => background })
    player.place('book', 0)
    player.playBook('book', 0)
    expect(stuckActions).toHaveLength(1)

    // 离开阅读画面：回调作废且不能在书架播放
    player.leave('book', false)
    expect(contextChanges()).toBeGreaterThan(0)
    stuckActions[0]?.()
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
    expect(spoken).toEqual([])

    // 直接在阅读外调用 playBook 也会被后台策略拦截，但单独念词仍可用
    player.playBook('book', 0)
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
    expect(spoken).toEqual([])
    const wordClip = setup(silent, undefined, { allowOutside: () => false })
    wordClip.player.playClip({ text: '雨', lang: 'ja' })
    expect(wordClip.spoken).toEqual(['雨'])

    // 留在书里点击重试，可以继续原句
    player.place('book', 0)
    player.playBook('book', 0)
    expect(stuckActions).toHaveLength(2)
    online = true
    stuckActions[1]?.()
    expect(player.getState()).toMatchObject({ playing: true, bookId: 'book' })
    online = false

    // 切到另一本书后，原书的继续回调也失效
    player.place('book', 1)
    player.playBook('book', 1)
    const stale = stuckActions.at(-1)
    player.place('other', 0)
    stale?.()
    expect(player.getState()).toMatchObject({ playing: false, bookId: 'other' })

    // 开启后台播放并在书架上运行后，若策略变为关闭，enforceBackground 立即停止并收起播放条
    background = true
    player.leave('other', false)
    player.playBook('book', 0)
    expect(player.getState()).toMatchObject({ playing: true, bar: true, bookId: 'book' })
    background = false
    player.enforceBackground()
    expect(player.getState()).toMatchObject({ playing: false, bar: false, bookId: null })
  })
})
