import { afterEach, expect, test, vi } from 'vitest'
import { type Sending, send } from './send.ts'

afterEach(() => vi.unstubAllGlobals())
const how: Sending = { service: 'deepgram', secret: async () => 'made-up', authorize: (key) => `Token ${key}`, timeout: 1000 }
const waits: number[] = []
const wait = async (ms: number) => void waits.push(ms)
/** 对方依次这样回答。数字是状态，null 是连不上 */
function answers(...list: (number | null)[]) {
  waits.length = 0
  const got: [string, RequestInit][] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    got.push([url, init])
    const status = list.length > 1 ? list.shift() : list[0]
    if (status === null || status === undefined) throw new TypeError('Failed to fetch')
    return new Response('{}', { status, headers: status === 429 ? { 'retry-after': '9' } : {} })
  })
  return got
}

test('密钥只放在头里，不带来源和 cookie', async () => {
  const got = answers(200)
  await send('https://x.test/a', { method: 'POST' }, how, wait)
  expect(got[0]?.[0]).not.toContain('made-up')
  expect(got[0]?.[1]).toMatchObject({ headers: { Authorization: 'Token made-up' }, credentials: 'omit', referrerPolicy: 'no-referrer' })
})
test('忙的时候等一会儿再发，对方说了要等多久就听它的', async () => {
  const got = answers(429, 503, 200)
  expect((await send('https://x.test', {}, how, wait)).status).toBe(200)
  expect(got).toHaveLength(3)
  expect(waits).toEqual([9000, 6000])
})
test.each([
  [401, 'deepgram.key'],
  [403, 'deepgram.key'],
  [402, 'deepgram.credit'],
  [400, 'deepgram.refused'],
  [500, 'deepgram.busy'],
  [null, 'offline'],
])('回答 %s 就是 %s', async (status, code) => {
  answers(status)
  await expect(send('https://x.test', {}, how, wait)).rejects.toThrow(code)
})
test('没有密钥就不发', async () => {
  const got = answers(200)
  await expect(send('https://x.test', {}, { ...how, secret: async () => null }, wait)).rejects.toThrow('deepgram.key')
  expect(got).toHaveLength(0)
})
