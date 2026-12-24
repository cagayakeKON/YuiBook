import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { fakeVoice } from '../../testing/voice.ts'
import type { Clip } from '../playback.ts'
import { type AheadPorts, createAhead, type Next } from './ahead.ts'
import { type AloudPorts, createAloud } from './aloud.ts'
import { isSilent, type Wanted, wordWanted } from './key.ts'

const clip = (text: string): Clip => ({ text, lang: 'ja' })
const wanted = ({ text }: { text: string }): Wanted | null => (isSilent(text) ? null : wordWanted({ text, lang: 'ja' }, 'Kore'))
function setup(more: Partial<AloudPorts> = {}) {
  const v = fakeVoice()
  const told: string[] = []
  const ports: AloudPorts = { sounds: v.sounds, wanted, bySystem: () => false, keyKnown: async () => true, agree: async () => 'ai', onFallback: (code) => told.push(code), ...more }
  return { v, told, aloud: createAloud(ports) }
}
test('引擎异常 无法读朗读缓存时停下且不把数据库错误当成服务错误', async () => {
  const { v, aloud } = setup()
  vi.spyOn(v.table, 'get').mockRejectedValueOnce(new Error('disk'))
  expect(await aloud(clip('雨が降る'), false)).toEqual({ error: 'storage.cache' })
  expect(v.asked).toHaveLength(0)
})
test('引擎异常 记播放次数失败只写日志且不打断播放', async () => {
  diagnostics.open('')
  const { v, aloud } = setup()
  vi.spyOn(v.sounds, 'played').mockRejectedValueOnce(new Error('private-error'))
  expect(await aloud(clip('風が吹く'), true)).toMatchObject({ from: 0 })
  expect(diagnostics.export()).toContain('storage.usage')
  expect(diagnostics.export()).not.toContain('private-error')
  expect(diagnostics.notices.getState()).toEqual([])
})

describe('用什么声音念', () => {
  test('没有念过就去请求；念过的马上给，不隔一拍', async () => {
    const { v, aloud } = setup()
    expect(await aloud(clip('雨が降る'), true)).toMatchObject({ from: 0 })
    expect(aloud(clip('雨が降る'), true)).toMatchObject({ from: 0 })
    expect(v.asked).toHaveLength(1)
  })
  test('没有密钥，本机也没有这一句：用系统的声音', async () => {
    const { v, aloud } = setup({ keyKnown: async () => false })
    expect(await aloud(clip('雨'), true)).toBe('system')
    expect(v.asked).toHaveLength(0)
  })
  test('启动后从另一处同步来的声音，没有密钥也能直接播放，不重复请求', async () => {
    const { v, aloud } = setup({ keyKnown: async () => false })
    expect(await v.table.any()).toBe(false)
    const w = wanted({ text: '雨が降る' }) as Wanted
    await v.reopen().get(w)
    expect(await aloud(clip('雨が降る'), false)).toMatchObject({ from: 0 })
    expect(v.asked).toHaveLength(1)
  })
  test('没有密钥，存着的照样能放', async () => {
    const { v, aloud } = setup({ keyKnown: async () => false })
    await v.sounds.get(wanted({ text: '雨が降る' }) as Wanted)
    expect(await aloud(clip('雨が降る'), true)).toMatchObject({ from: 0 })
    expect(await aloud(clip('風が吹く'), true)).toBe('system')
  })
  test('选了系统的声音，存着的也不用', async () => {
    const { v, aloud } = setup({ bySystem: () => true })
    await v.sounds.get(wanted({ text: '雨が降る' }) as Wanted)
    expect(aloud(clip('雨が降る'), false)).toBe('system')
  })
  test('没有字的停一下就过去，不花钱', () => {
    const { v, aloud } = setup()
    expect(aloud(clip('……'), false)).toBe('quiet')
    expect(v.asked).toHaveLength(0)
  })
  test('第一次要花钱以前问一次。选系统的就用系统的，关掉就不念', async () => {
    expect(await setup({ agree: async () => 'system' }).aloud(clip('雨'), true)).toBe('system')
    const { v, aloud } = setup({ agree: async () => null })
    expect(await aloud(clip('雨'), true)).toEqual({ error: null })
    expect(v.asked).toHaveLength(0)
  })
  test('没有网：只听一句时换成系统的声音，说为什么；连续播放时停下', async () => {
    const { v, told, aloud } = setup()
    v.service.answer = async () => Promise.reject(new Error('offline'))
    expect(await aloud(clip('雨'), true)).toBe('system')
    expect(told).toEqual(['offline'])
    expect(await aloud(clip('雨'), false)).toEqual({ error: 'offline' })
  })
  test('只有这一句被拒绝：连续播放时这一句用系统的声音，不停下', async () => {
    const { v, told, aloud } = setup()
    v.service.answer = async () => Promise.reject(new Error('openrouter.refused'))
    expect(await aloud(clip('雨'), false)).toBe('system')
    expect(told).toEqual([])
    expect(v.asked).toHaveLength(2)
  })
  test('单句循环不算好几次省钱', async () => {
    const { v, aloud } = setup()
    for (let i = 0; i < 5; i++) await aloud(clip('雨が降る'), false)
    expect(await v.table.get((wanted({ text: '雨が降る' }) as Wanted).key)).toMatchObject({ uses: 1 })
  })
})

describe('往后做几句', () => {
  const settled = () => new Promise((done) => setTimeout(done, 300))
  function ahead(lines: string[], more: Partial<AheadPorts> = {}) {
    const v = fakeVoice()
    const state = { on: true }
    const next = (_: string, i: number): Next => (lines[i] === undefined ? 'end' : { wanted: wanted({ text: lines[i] }), seconds: 6 })
    return { v, state, keep: createAhead({ sounds: v.sounds, next, allowed: () => true, going: () => state.on, rate: () => 1, ...more }) }
  }
  const lines = Array.from({ length: 12 }, (_, i) => `第${i}句在这里。`)
  test('只做够 20 秒的，往前走一句就再做一句', async () => {
    const { v, keep } = ahead(lines)
    keep('b', 0)
    await settled()
    expect(v.texts().sort()).toEqual(lines.slice(1, 5))
    keep('b', 1)
    await settled()
    expect(v.asked).toHaveLength(5)
  })
  test('最多同时发 3 句；停下以后不再发新的', async () => {
    const { v, state, keep } = ahead(lines)
    const { promise: gate, resolve: open } = Promise.withResolvers<void>()
    const answer = v.service.answer
    v.service.answer = async (text) => gate.then(() => answer(text))
    keep('b', 0)
    await settled()
    expect(v.asked).toHaveLength(3)
    state.on = false
    open()
    await settled()
    expect(v.asked).toHaveLength(3)
    expect(await v.table.under('w/')).toHaveLength(3)
  })
  test('没有网就不往下发；某一句被拒绝不影响后面的', async () => {
    const { v, keep } = ahead(lines)
    v.service.answer = async () => Promise.reject(new Error('offline'))
    keep('b', 0)
    await settled()
    expect(v.asked).toHaveLength(3)
    const other = ahead(lines)
    const answer = other.v.service.answer
    other.v.service.answer = async (text) => (text === lines[1] ? Promise.reject(new Error('openrouter.refused')) : answer(text))
    other.keep('b', 0)
    await settled()
    expect(await other.v.table.under('w/')).toHaveLength(3)
  })
  test.each(['未同意付费', '空间不足'])('%s时，每个缺少的声音只从本机查一次', async (reason) => {
    const { v, keep, state } = ahead(lines, { allowed: () => reason !== '未同意付费' })
    if (reason === '空间不足') v.sounds.isFull = () => true
    const reads = vi.spyOn(v.table, 'get')
    keep('b', 0)
    await settled()
    state.on = false
    expect(v.asked).toHaveLength(0)
    expect(reads).toHaveBeenCalledTimes(4)
  })
})
