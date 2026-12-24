import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { fakeText } from '../../testing/explain.ts'
import { createTrier } from './trial.ts'

const answer = JSON.stringify({ kind: 'sentence', text: 'x', pos: 'X', reading: '', meaning: '她不再和我说话了。', parts: [], note: '', senses: [], grammar: [], related: [] })
test('试一句：说得出几秒、多少钱；不存，再试就再问一次', async () => {
  const text = fakeText()
  let time = 0
  const trier = createTrier(text.ask, () => time)
  text.service.answer = async (_ask, onText) => {
    time += 2300
    onText(answer.slice(0, 60))
    expect(trier.trials.getState().m).toMatchObject({ state: 'running', first: 2300 })
    time += 1800
    return { text: answer }
  }
  await trier.run('m', 'ja', 'zh-Hans')
  expect(trier.trials.getState().m).toMatchObject({ state: 'done', first: 2300, total: 4100, result: { meaning: '她不再和我说话了。' } })
  expect(trier.trials.getState().m?.cost).toBeGreaterThan(0)
  await trier.run('m', 'ja', 'zh-Hans')
  expect(text.asked).toHaveLength(2)
  expect(await text.table.answers('')).toEqual([])
})
test('没有做成：留下原因', async () => {
  const text = fakeText()
  const trier = createTrier(text.ask)
  text.service.answer = async () => ({ text: '{}' })
  await trier.run('m', 'en', 'zh-Hans')
  expect(trier.trials.getState().m).toMatchObject({ state: 'failed', code: 'explain.bad' })
})
test('试用期间更换母语，较早返回或更晚失败的请求都不能覆盖当前语言', async () => {
  const text = fakeText()
  const trier = createTrier(text.ask)
  const first = Promise.withResolvers<{ text: string }>()
  text.service.answer = async (q) => (q.system.includes('Simplified Chinese') ? first.promise : { text: answer.replace('她不再和我说话了。', 'She stopped talking to me.') })
  const old = trier.run('m', 'ja', 'zh-Hans')
  await trier.run('m', 'ja', 'en')
  first.resolve({ text: '{}' })
  await old
  expect(trier.trials.getState().m).toMatchObject({ state: 'done', native: 'en', result: { meaning: 'She stopped talking to me.', explainLang: 'en' } })
})
