import 'fake-indexeddb/auto'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { type Chat, chat, openrouter } from './index.ts'

const base: Chat = { model: 'example', system: '说明', user: [{ text: '原文' }], effort: null, most: null, pace: 'now' }
const lines = (...rows: unknown[]) => new Response(rows.map((row) => `data: ${typeof row === 'string' ? row : JSON.stringify(row)}\r\n`).join(''))
const reply = (content: string, reason?: string) => ({ choices: [{ delta: { content }, finish_reason: reason }] })
const send = (...rows: unknown[]) => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => lines(...rows))
  vi.stubGlobal('fetch', request)
  return request
}
beforeAll(async () => {
  vi.stubGlobal('fetch', async () => Response.json({ data: { usage: 0, limit: 10, limit_remaining: 8 } }))
  expect(await openrouter.connect('fake-token')).toBeNull()
})
afterAll(() => vi.unstubAllGlobals())
test('引擎异常 整次付费回答不可读应停止而非再问', async () => {
  const request = send('private-detail', '{', '[DONE]')
  await expect(chat(base)).rejects.toThrow('ai.response')
  expect(request).toHaveBeenCalledOnce()
})
test('引擎异常 同次文本响应多个损坏数据块只记录一次且保留有效文字', async () => {
  diagnostics.open('')
  const request = send('private-detail', '{', reply('雨', 'stop'), '[DONE]')
  expect(await chat(base)).toMatchObject({ finish: 'done', text: '雨' })
  expect(request).toHaveBeenCalledOnce()
  expect(diagnostics.export().match(/ai\.response/g)).toHaveLength(1)
  expect(diagnostics.export()).not.toContain('private-detail')
  expect(diagnostics.notices.getState()).toEqual([])
})

test('混合文字和图片按顺序发送，弹性档、保密和回答格式都带上。用量在回答之后也能读到', async () => {
  const format = { name: 'item', schema: { type: 'object' } }
  const request = send('bad', {}, { id: 'answer-id' }, reply('第一'), '{', reply('句', 'stop'), { usage: { prompt_tokens: 10, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 3 }, completion_tokens_details: { reasoning_tokens: 4 }, cost: 0.01 } }, '[DONE]')
  const parts: string[] = []
  const result = await chat({ ...base, format, effort: 'low', most: 100, pace: 'flex', user: [{ image: 'data:sample' }, ...base.user] }, (part) => parts.push(part))
  expect(parts).toEqual(['第一', '第一句'])
  expect(result).toEqual({ text: '第一句', finish: 'done', id: 'answer-id', spent: { input: 10, output: 20, cached: 3, reasoning: 4, cost: 0.01 } })
  const options = request.mock.calls[0]?.[1]
  expect(options).toMatchObject({ headers: { Authorization: 'Bearer fake-token' }, credentials: 'omit' })
  expect(JSON.parse(String(options?.body))).toMatchObject({
    model: 'example',
    stream: true,
    service_tier: 'flex',
    reasoning: { effort: 'low' },
    max_tokens: 100,
    provider: { data_collection: 'deny', require_parameters: true },
    response_format: { type: 'json_schema', json_schema: { ...format, strict: true } },
    messages: [
      { role: 'system', content: '说明' },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: 'data:sample' } },
          { type: 'text', text: '原文' },
        ],
      },
    ],
  })
})
test.each([
  ['length', 'long'],
  ['content_filter', 'content'],
  ['error', 'cut'],
  ['unknown', 'done'],
  [undefined, 'cut'],
])('解释流结束原因为 %s 时保留收到的文字', async (reason, finish) => {
  const request = send(reply('收到', reason), { usage: { input_tokens: 7, output_tokens: 9 } }, { error: { code: 'late' } })
  expect(await chat(base)).toEqual({ text: '收到', finish, id: null, spent: { input: 7, output: 9, cached: 0, reasoning: 0, cost: 0 } })
  const body = JSON.parse(String(request.mock.calls[0]?.[1].body))
  for (const field of ['reasoning', 'service_tier', 'response_format', 'max_tokens']) expect(body).not.toHaveProperty(field)
  expect(request).toHaveBeenCalledTimes(1)
})
test('模型在写出字以前拒绝内容，一次就停下', async () => {
  const request = send({ error: { message: 'blocked by safety' } })
  await expect(chat(base)).rejects.toThrow('content')
  expect(request).toHaveBeenCalledTimes(1)
})
test('还没写出字就说忙，暂停以后即便到了重试时间也不再发送', async () => {
  const request = send({ error: { code: 429 } })
  let running = true
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  try {
    const result = expect(chat({ ...base, running: () => running })).rejects.toThrow('stopped')
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    running = false
    await vi.advanceTimersByTimeAsync(1600)
    await result
    expect(request).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
