import { expect, it, vi } from 'vitest'
import { contentStore } from '../../data/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { loadExamples } from './examples.ts'

vi.mock('../../data/index.ts', () => ({ contentStore: { examples: vi.fn() } }))
it('示例读取失败时并发调用共享降级结果，下一次可以重新读取', async () => {
  const read = vi.mocked(contentStore.examples).mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce([])
  await expect(Promise.all([loadExamples(), loadExamples()])).resolves.toEqual([[], []])
  expect(read).toHaveBeenCalledTimes(1)
  await loadExamples()
  expect(read).toHaveBeenCalledTimes(2)
  expect(diagnostics.export()).toContain('lookup.examples')
  expect(diagnostics.notices.getState()).toEqual([])
})
