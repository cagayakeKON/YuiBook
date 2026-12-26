import { recordSchemas } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { Files } from '../content/files.ts'
import { Usage } from '../usage/index.ts'
import { rowKinds } from './kinds.ts'

/**
 * 用户的数据全部要同步，一样都不能漏（2026-12-24 用户要求）。
 * 加了新的表，要么让它同步，要么写在 LOCAL 里说清楚为什么只留在这台设备上。
 */
const LOCAL: Record<string, string> = {
  unsent: '记着哪些还没有交，是同步自己用的',
  pieces: '下载到一半的几段，下完就删',
  cleanup: '本机待清理的任务。清理结果随用户数据同步。',
  unsettled: '等着问这次花了多少钱，问到了就记进 days',
  applied: '本机用量入账幂等去重凭据，防崩溃重放重复计费，用量本身随 days 同步',
}
test('本机的每一张表，不是在同步，就是写明了为什么不用', () => {
  const [files, usage] = [new Files('complete-files'), new Usage('complete-usage')]
  const synced = ['files', ...rowKinds(files, usage, 'me').map((k) => k.table.name)]
  const all = [...files.tables, ...usage.tables].map((t) => t.name)
  expect([...new Set(all)].filter((name) => !synced.includes(name) && !(name in LOCAL))).toEqual([])
  // 交上去靠的是“改了哪些”的记号，会同步的表都要记
  expect(synced.filter((name) => !all.includes(name))).toEqual([])
})
test('记录一共这几种，都走同一条路同步', () => {
  expect(Object.keys(recordSchemas).sort()).toEqual(['bookmarks', 'books', 'edits', 'favorites', 'lookups', 'notes', 'progress', 'settings', 'tags', 'timing_edits', 'words'])
})
