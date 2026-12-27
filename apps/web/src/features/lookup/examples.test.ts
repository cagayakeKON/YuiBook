import { expect, it, vi } from 'vitest'
import { contentStore } from '../../data/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { readSample } from '../../testing/shelf.ts'
import { examplePicture, loadExamples } from './examples.ts'

vi.mock('../../data/index.ts', () => ({ contentStore: { examples: vi.fn() } }))
it('预置答案读取失败时并发查询一起失败，下一次可以重新读取', async () => {
  const read = vi
    .mocked(contentStore.examples)
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce(await readSample('lookup.zh-Hans.json'))
  await Promise.all([expect(loadExamples('zh-Hans')).rejects.toThrow('private'), expect(loadExamples('zh-Hans')).rejects.toThrow('private')])
  expect(read).toHaveBeenCalledTimes(1)
  await expect(loadExamples('zh-Hans')).resolves.toHaveLength(4)
  expect(read).toHaveBeenCalledTimes(2)
  expect(diagnostics.export()).toContain('lookup.examples')
  expect(diagnostics.notices.getState()).toEqual([])
})
it('缺少部分示例时不能当作查询未命中，重新读取后只复用相同母语的示例', async () => {
  const read = vi
    .mocked(contentStore.examples)
    .mockClear()
    .mockResolvedValueOnce([])
    .mockImplementation((lang) => readSample(`lookup.${lang}.json`))
  await expect(loadExamples('en')).rejects.toThrow()
  const [en, ja] = await Promise.all([loadExamples('en'), loadExamples('ja')])
  expect(en[0]).toMatchObject({ query: '名残', explainLang: 'en', meaning: 'a trace left after something has passed' })
  expect(ja[0]).toMatchObject({ query: '名残', explainLang: 'ja', meaning: '何かが終わったあとに残るもの' })
  expect(await loadExamples('en')).toBe(en)
  expect(read).toHaveBeenCalledTimes(3)
  expect(ja[3]?.image).toBe('/images/notice.jpg')
  expect(examplePicture(ja[3]?.image ?? '')).toMatch(/^data:image\/jpeg;base64,/)
  expect(examplePicture('my-photo')).toBe('my-photo')
})
