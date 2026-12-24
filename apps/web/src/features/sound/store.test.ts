import { afterEach, expect, test, vi } from 'vitest'
import { confirmRecording, useRecordingForm } from './store.ts'

const attach = vi.hoisted(() => vi.fn())
vi.mock('../../data/index.ts', () => ({ getData: () => ({ library: { book: () => ({ id: 'a' }) } }) }))
vi.mock('../../engine/align/index.ts', () => ({ attachRecording: attach }))
vi.mock('../../platform/index.ts', () => ({ shortOf: async () => 0 }))
vi.mock('../player/index.ts', () => ({ isPlaying: () => false }))
afterEach(() => vi.resetAllMocks())
test('记录存盘失败已有重试弹窗，配录音不另报错或返回成功。文件写入失败仍原位提示', async () => {
  const ready = () => useRecordingForm.setState({ bookId: 'a', open: true, sound: { file: new File(['audio'], 'book.mp3'), duration: 10 }, step: 'idle', message: null })
  ready()
  attach.mockRejectedValueOnce(new Error('storage.unsaved'))
  expect(await confirmRecording()).toBeNull()
  expect(useRecordingForm.getState()).toMatchObject({ open: false, message: null })
  ready()
  attach.mockRejectedValueOnce(new Error('full'))
  expect(await confirmRecording()).toBeNull()
  expect(useRecordingForm.getState()).toMatchObject({ open: true, step: 'idle', message: { code: 'storage' } })
})
