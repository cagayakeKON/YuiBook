import { expect, test } from 'vitest'
import { identifyVolumes } from './volumes.ts'

test('一次只发书名，保留无卷号的结果', async () => {
  const titles = ['物語【六・五】夏篇', 'Catch 22']
  expect(
    await identifyVolumes(titles, async (prompt, how) => {
      expect(JSON.parse(prompt.user)).toEqual(titles)
      expect(how.images).toBeUndefined()
      return { text: '{"volumes":["6.5",""]}', finish: 'done', model: 'fake', cost: 0 }
    }),
  ).toEqual(['6.5', ''])
})

test.each(['{"volumes":["1"]}', '{"volumes":["1","<b>"]}', 'not JSON'])('拒绝错位或格式无效的结果 %s', async (text) => {
  await expect(identifyVolumes(['a', 'b'], async () => ({ text, finish: 'done', model: 'fake', cost: 0 }))).rejects.toThrow()
})
