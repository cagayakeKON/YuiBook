import { describe, expect, test, vi } from 'vitest'
import { createPlayback, usesVolumeKeys } from '../../engine/playback.ts'
import type { AudioPlayer, NativePlaybackSyncState } from '../../platform/index.ts'
import { buildAudioHandle, decidePendingProgressMerge } from './nativeAudio.ts'

describe('Android 原生音频句柄、队列映射与跨设备进度合并', () => {
  test('P1-4: 同书不同片段、类别、版本或超长同前缀路径均生成互不冲突的不可变句柄', () => {
    const prefix = 'books/very-long-book-identifier/speech/voice-name/chapter-001/'
    const rec1 = buildAudioHandle('s1', 'yume', 'recording', `${prefix}segment-0001.mp3`, 1)
    const rec2 = buildAudioHandle('s1', 'yume', 'recording', `${prefix}segment-0002.mp3`, 1)
    const ai1 = buildAudioHandle('s1', 'yume', 'ai', `${prefix}segment-0001.mp3`, 1001)
    const ai2 = buildAudioHandle('s1', 'yume', 'ai', `${prefix}segment-0001.mp3`, 1002)
    const otherSpace = buildAudioHandle('s2', 'yume', 'recording', `${prefix}segment-0001.mp3`, 1)
    expect(new Set([rec1, rec2, ai1, ai2, otherSpace]).size).toBe(5)
  })

  test('P0-4: 原生状态按 sentenceId 映射全书真实下标（不因队列内 index=0 跳回首句），且 playClip 不改书进度', () => {
    const listeners: ((s: NativePlaybackSyncState) => void)[] = []
    const fireSync = (s: NativePlaybackSyncState) => {
      for (const l of listeners) l(s)
    }
    const onSentence = vi.fn()
    const fakeAudio: AudioPlayer = {
      isNativeTimeline: true,
      hold: () => undefined,
      play: async () => undefined,
      resume: () => undefined,
      pause: () => undefined,
      seek: () => undefined,
      setRate: () => undefined,
      time: () => 0,
      ended: () => false,
      onTime: () => undefined,
      onBroken: () => undefined,
      onNativeSync: (cb) => {
        listeners.push(cb)
        return () => undefined
      },
    }
    const ids = ['c001-0001', 'c001-0002', 'c001-0003', 'c001-0004']
    const pb = createPlayback({
      audio: fakeAudio,
      track: () => ({ lang: 'ja', count: ids.length, text: (i) => `s${i}`, starts: [0, 1, 2, 3], duration: 4 }),
      options: () => ({ rate: 1, loop: false, gap: false }),
      aloud: () => ({ url: 'blob:1', from: 0, to: 1, fileId: 'f1', version: 1 }),
      ahead: () => undefined,
      onSentence,
      indexOf: (_bookId, sid) => ids.indexOf(sid),
      onError: () => undefined,
      onStuck: () => undefined,
    })

    // 从第 3 句（index=2）开始播放
    pb.playBook('yume', 2)
    expect(pb.getState().index).toBe(2)

    // 模拟原生队列内 sentenceIndex=0，但 sentenceId='c001-0004'（全书第 4 句，index=3）
    fireSync({ bookId: 'yume', sentenceIndex: 0, sentenceId: 'c001-0004', position: 0.5, playing: true, waitingGap: false, ended: false })
    expect(pb.getState().index).toBe(3)
    expect(onSentence).toHaveBeenLastCalledWith('yume', 3)

    const paused = { bookId: 'yume', sentenceIndex: 0, sentenceId: 'c001-0004', position: 0.6, playing: false, waitingGap: false, ended: false }
    fireSync({ ...paused, buffering: true })
    expect(usesVolumeKeys(pb.getState())).toBe(true)
    fireSync({ ...paused, waitingGap: true })
    expect(usesVolumeKeys(pb.getState())).toBe(true)
    fireSync({ ...paused, pauseReason: 'user' })
    expect(usesVolumeKeys(pb.getState())).toBe(false)
    fireSync({ ...paused, playing: true })
    fireSync({ ...paused, ended: true })
    expect(usesVolumeKeys(pb.getState())).toBe(false)
    // 独立试听 playClip 不得修改书的阅读进度
    onSentence.mockClear()
    pb.playClip({ text: '夢', lang: 'ja' })
    fireSync({ ...paused, ended: true })
    expect(usesVolumeKeys(pb.getState())).toBe(true)
    fireSync({ bookId: '__clip__', sentenceIndex: 0, sentenceId: 'clip-0', position: 0.2, playing: true, waitingGap: false, ended: false })
    expect(onSentence).not.toHaveBeenCalled()
    fireSync({ bookId: '__clip__', sentenceIndex: 0, sentenceId: 'clip-0', position: 0.3, playing: false, waitingGap: false, ended: false, pauseReason: 'user' })
    expect(pb.getState().clip).toBeNull()
  })

  test('P1-4/进度冲突: 安卓旧后台进度（第100句）不会覆盖 iPad 较新进度（第200句）', () => {
    expect(decidePendingProgressMerge({ bookId: 'yume', sentenceId: 's100', updatedAt: 1000 }, true, 2000)).toBe('skip')
    expect(decidePendingProgressMerge({ bookId: 'yume', sentenceId: 's100', updatedAt: 2000 }, true, 2000)).toBe('skip')
    expect(decidePendingProgressMerge({ bookId: 'yume', sentenceId: 's250', updatedAt: 3000 }, true, 2000)).toBe('apply')
    expect(decidePendingProgressMerge({ bookId: 'yume', sentenceId: 's250', updatedAt: 3000 }, false, 0)).toBe('defer')
  })
})
