import { lookupRecord } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { groupHistoryByDate } from './historyGroups.ts'

const record = (id: string, lookedAt?: number) =>
  lookupRecord.parse({
    id,
    v: 1,
    updatedAt: lookedAt ?? 1,
    ...(lookedAt !== undefined ? { lookedAt } : {}),
    lang: 'ja',
    query: id,
    meaning: '意思',
    ref: { type: 'word', lang: 'ja', lemma: id },
  })

test('按今天、昨天、同年、跨年和缺少日期分别归组并保留顺序', () => {
  const now = new Date(2026, 11, 25, 15, 0, 0)
  const items = [
    record('今天一', new Date(2026, 11, 25, 12, 0).getTime()),
    record('今天二', new Date(2026, 11, 25, 8, 30).getTime()),
    record('昨天', new Date(2026, 11, 24, 21, 0).getTime()),
    record('本月早些', new Date(2026, 11, 18, 9, 0).getTime()),
    record('去年', new Date(2025, 9, 3, 10, 0).getTime()),
    record('无日期'),
  ]
  const groups = groupHistoryByDate(items, { today: '今天', yesterday: '昨天', undated: '日期未知', locale: 'zh-CN' }, now)
  expect(groups.map((g) => g.items.map((x) => x.query))).toEqual([['今天一', '今天二'], ['昨天'], ['本月早些'], ['去年'], ['无日期']])
  expect(groups[0]?.label).toBe('今天')
  expect(groups[1]?.label).toBe('昨天')
  expect(groups[2]?.label).toContain('18')
  expect(groups[3]?.label).toContain('2025')
  expect(groups[4]?.label).toBe('日期未知')
})

test('空列表返回空分组，非法时间戳归入无日期组', () => {
  const now = new Date(2026, 11, 25, 15, 0, 0)
  const labels = { today: 'Today', yesterday: 'Yesterday', undated: 'Date unavailable', locale: 'en-US' }
  expect(groupHistoryByDate([], labels, now)).toEqual([])
  const bad = { ...record('bad'), lookedAt: 1e20 }
  expect(groupHistoryByDate([bad], labels, now)).toEqual([{ key: 'undated', label: 'Date unavailable', items: [bad] }])
})
