import { expect, test, vi } from 'vitest'
import { TOKENS_PER_SECOND } from '../speech/sounds.ts'
import { pressSpeech } from './pressSpeech.ts'
import type { SerializableSpeechItem } from './types.ts'

const mocks = vi.hoisted(() => ({ press: vi.fn(), models: [] as object[], load: vi.fn() }))
vi.mock('../speech/worker.ts', () => ({ press: mocks.press }))
vi.mock('../openrouter/index.ts', () => ({ loadCatalog: mocks.load, catalog: { speech: { getState: () => ({ models: mocks.models }) } } }))

const meta = { lang: 'ja', text: '雨が降る。', style: '', model: 'voice' } as SerializableSpeechItem
test('后台收回来的声音按真的长度记时长和用量；价格还没有取到时先记 0', async () => {
  const mp3 = new Uint8Array(8000)
  mocks.press.mockResolvedValue({ seconds: 2, mp3 })
  const bytes = new Uint8Array([1, 2, 3])
  const first = await pressSpeech(bytes, 'audio/pcm', meta)
  expect(mocks.press.mock.calls[0]?.slice(1, 2)).toEqual(['audio/pcm'])
  // 交给另一个线程的是一份拷贝，原来的还能再用
  expect(mocks.press.mock.calls[0]?.[0]).not.toBe(bytes.buffer)
  expect(first).toMatchObject({ mp3, spent: { requests: 1, seconds: 2, output: Math.ceil(2 * TOKENS_PER_SECOND), cost: 0, guessed: 1 } })
  expect(first.length).toBeGreaterThan(0)
  mocks.models = [{ id: 'voice', price: { input: 1, output: 0.5 } }]
  const second = await pressSpeech(bytes, 'audio/pcm', meta)
  expect(second.spent.cost).toBeCloseTo((second.spent.input ?? 0) + (second.spent.output ?? 0) * 0.5)
})
test('太短、听不出来的不算一句', async () => {
  mocks.press.mockResolvedValue({ seconds: 0.1, mp3: null })
  expect(await pressSpeech(new Uint8Array(4), 'audio/pcm', meta)).toMatchObject({ mp3: null, length: 0 })
})
