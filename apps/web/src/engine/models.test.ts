import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { setSettings, useSettings } from '../data/settings.ts'
import { chooseModel, costOf, defaultModel, MODELS, modelFor, USES } from './models.ts'
import { catalog, loadCatalog, readCatalog } from './openrouter/index.ts'

beforeEach(() => setSettings({ models: {} }))
afterEach(() => vi.unstubAllGlobals())

describe('选模型', () => {
  test('四件事都有默认的，没选过也不是空的', () => {
    expect(USES).toEqual(['text', 'speech', 'hear', 'decide'])
    for (const use of USES) {
      expect(modelFor(use).id).toBeTruthy()
      expect(modelFor(use)).toEqual(defaultModel(use))
      const all = MODELS[use].suggested.map((m) => m.id)
      expect(new Set(all).size).toBe(all.length)
    }
  })
  test('换了只影响这一件事；选回默认的就不再记，以后跟着默认的走', () => {
    chooseModel('text', { id: 'maker/writer', name: 'Writer' })
    expect(modelFor('text')).toEqual({ id: 'maker/writer', name: 'Writer' })
    expect(modelFor('speech')).toEqual(defaultModel('speech'))
    chooseModel('text', defaultModel('text'))
    expect(useSettings.getState().models).toEqual({})
  })
  test('只存编号和名字', () => {
    chooseModel('hear', MODELS.hear.suggested[1] ?? defaultModel('hear'))
    expect(useSettings.getState().models).toEqual({ hear: { id: 'nova-2', name: 'Nova-2' } })
  })
  test('推荐的每一句说明都有翻译', async () => {
    const { models } = JSON.parse(await readFile(new URL('../../../../packages/locales/zh-Hans/settings.json', import.meta.url), 'utf8'))
    for (const use of USES) for (const { note } of MODELS[use].suggested) if (note) expect(models.note[note], note).toBeTruthy()
  })
})

describe('大约多少钱', () => {
  const price = (input: number, output: number) => ({ input: input / 1e6, output: output / 1e6 })
  test('整本解析：推荐的按半价的弹性档算，别的按原价', () => {
    expect(costOf('text', 'google/gemini-4-hydrogen', price(1.5, 7.5))?.dollars).toBeCloseTo(3.19, 2)
    expect(costOf('text', 'maker/writer', price(1.5, 7.5))).toEqual({ per: 'book', dollars: expect.closeTo(6.38, 2) })
  })
  test('朗读只算得出 Gemini 的，别家怎么收费不一样，不猜', () => {
    expect(costOf('speech', 'google/gemini-3.8-flash-lite-tts', price(0.5, 6))).toEqual({ per: 'hour', dollars: expect.closeTo(0.54, 2) })
    expect(costOf('speech', 'maker/voice', price(15, 0))).toBeNull()
  })
  test('决策按每百万 token；不知道价格就不写', () => {
    expect(costOf('decide', 'typesafe/jev-1.16', price(0.021, 0))).toEqual({ per: 'million', dollars: expect.closeTo(0.021, 4) })
    expect(costOf('decide', 'typesafe/jev-1.16', null)).toBeNull()
    expect(costOf('hear', 'nova-3', null)).toEqual({ per: 'hour', dollars: 0.26 })
  })
})

describe('OpenRouter 的列表', () => {
  const one = (id: string, more: object = {}) => ({
    id,
    name: id,
    created: 1,
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    pricing: { prompt: '0.000001', completion: '0.000002' },
    supported_parameters: ['structured_outputs'],
    ...more,
  })
  const read = (data: unknown[], use: 'text' | 'speech' | 'decide' = 'text') => readCatalog(use, { data }, '2026-12-23')
  const names = (data: unknown[], use?: 'text' | 'speech' | 'decide') => read(data, use)?.models.map((m) => m.id)

  test('不合用的不列：不能固定格式、批量和免费的变体、会自己变的、价格不定的、已经停用的', () => {
    const data = [one('a/ok'), one('a/loose', { supported_parameters: [] }), one('a/ok:batch'), one('a/ok:free'), one('~a/latest'), one('a/auto', { pricing: { prompt: '-1', completion: '-1' } }), one('a/old', { expiration_date: '2026-12-01' })]
    expect(names(data)).toEqual(['a/ok'])
    // 看还在不在时，用的是全部
    expect(read(data)?.all.has('a/loose')).toBe(true)
  })
  test('新的在前；有一个看不懂不影响别的', () => {
    expect(names([one('a/1', { created: 1 }), { id: 'broken' }, null, one('a/3', { created: 3 }), one('a/2', { created: 2 })])).toEqual(['a/3', 'a/2', 'a/1'])
  })
  test('朗读的要能选声音；按次收费的不当成免费', () => {
    const speech = { architecture: { input_modalities: ['text'], output_modalities: ['speech'] } }
    expect(names([one('a/voice', { ...speech, supported_voices: ['x'] }), one('a/none', { ...speech, supported_voices: null })], 'speech')).toEqual(['a/voice'])
    const decide = { architecture: { input_modalities: ['text', 'image'], output_modalities: ['decisions'] }, supported_parameters: [] }
    const [m] = read([one('a/d', { ...decide, pricing: { prompt: '0', completion: '0', request: '0.001' }, expiration_date: '2027-01-28' })], 'decide')?.models ?? []
    expect(m).toEqual({ id: 'a/d', name: 'a/d', price: null, sees: true, ends: '2027-01-28', voices: [], least: null, capped: false })
  })
  test('回来的不是列表，就当没有取到', () => {
    expect(readCatalog('text', { error: 'x' }, '2026-12-23')).toBeNull()
    expect(read([])).toBeNull()
  })
  test('连不上可以再试；取到以后不再取。不带密钥，也不让对方按格式筛', async () => {
    const asked: { url: string; init: RequestInit }[] = []
    let down = true
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push({ url, init })
      if (down) throw new TypeError('offline')
      return Response.json({ data: [one('a/ok')] })
    })
    await loadCatalog('text')
    expect(catalog.text.getState()).toMatchObject({ state: 'failed', problem: 'offline' })
    down = false
    await Promise.all([loadCatalog('text'), loadCatalog('text')])
    await loadCatalog('text')
    expect(catalog.text.getState()).toMatchObject({ state: 'ready', problem: null })
    expect(asked.map((a) => a.url)).toEqual(Array(2).fill('https://openrouter.ai/api/v1/models?output_modalities=text'))
    expect(asked.every((a) => a.init.headers === undefined && a.init.credentials === 'omit')).toBe(true)
  })
})
