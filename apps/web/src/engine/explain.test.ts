import { lookupResult } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { askAbout, connectExplainer, explain } from './explain.ts'

const request = { text: '蜻蛉', image: null, preview: null }
const about = { query: '蜻蛉', meaning: '蜻蜓', lang: 'ja' }

test('没有连接 AI 时，说明没有连接，不编一个答案', async () => {
  expect(await explain(request)).toEqual({ error: 'explain.notConnected' })
  expect(await askAbout(about, '读音？')).toEqual({ error: 'explain.notConnected' })
})
test('连接以后用连上的那个；它出错时说没做成', async () => {
  const result = lookupResult.parse({ kind: 'word', lang: 'ja', query: '蜻蛉', meaning: '蜻蜓' })
  connectExplainer({ explain: async () => ({ result }), ask: async () => ({ text: 'とんぼ' }) })
  expect(await explain(request)).toEqual({ result })
  expect(await askAbout(about, '读音？')).toEqual({ text: 'とんぼ' })

  connectExplainer({ explain: () => Promise.reject(new Error('x')), ask: () => Promise.reject(new Error('x')) })
  expect(await explain(request)).toEqual({ error: 'explain.failed' })
  expect(await askAbout(about, '读音？')).toEqual({ error: 'explain.failed' })
})
