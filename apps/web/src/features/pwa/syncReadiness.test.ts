import { bookRecord, favoriteRecord } from '@yuibook/shared'
import { describe, expect, test } from 'vitest'
import { assessSyncReadiness, hasPersonalLocalData, isOnlySampleShelf, type SyncReadinessInput } from './syncReadiness.ts'

const baseInput = (patch: Partial<SyncReadinessInput> = {}): SyncReadinessInput => ({
  signedIn: true,
  expired: false,
  online: true,
  sync: { at: 1_700_000_000_000, working: false, trouble: null, waiting: 0, held: 0 },
  cloud: { full: false, bigCount: 0 },
  jobs: [],
  ...patch,
})

const emptyRecords = () => ({
  books: new Map(),
  favorites: new Map(),
  notes: new Map(),
  bookmarks: new Map(),
  edits: new Map(),
  progress: new Map(),
  lookups: new Map(),
  timing_edits: new Map(),
  tags: new Map(),
})

describe('Safari 切换前的记录同步与文件上传完成度评估', () => {
  test('未登录和刚登录但未完成同步时绝不宣称已同步', () => {
    expect(assessSyncReadiness(baseInput({ signedIn: false }))).toMatchObject({
      records: 'signedOut',
      uploads: 'signedOut',
      confirmedComplete: false,
    })

    // 仅登录成功但尚未完成首次同步（at === null）返回 unknown。
    expect(assessSyncReadiness(baseInput({ sync: { at: null, working: false, trouble: null, waiting: 0, held: 0 } }))).toMatchObject({
      records: 'unknown',
      uploads: 'unknown',
      confirmedComplete: false,
      needsAttention: true,
      showCloudAction: true,
    })
  })

  test('区分记录同步和书籍/录音上传状态：覆盖上传中、暂停、空间满、失败、离线、过期和未知状态', () => {
    expect(assessSyncReadiness(baseInput({ jobs: [{ kind: 'upload', state: 'running' }] }))).toMatchObject({
      records: 'complete',
      uploads: 'uploading',
      confirmedComplete: false,
      showJobsAction: true,
    })

    expect(assessSyncReadiness(baseInput({ jobs: [{ kind: 'upload', state: 'paused' }] }))).toMatchObject({
      records: 'complete',
      uploads: 'paused',
      confirmedComplete: false,
      needsAttention: true,
      showJobsAction: true,
    })

    expect(assessSyncReadiness(baseInput({ cloud: { full: true, bigCount: 1 }, jobs: [{ kind: 'upload', state: 'paused', error: 'cloud.full' }] }))).toMatchObject({
      records: 'complete',
      uploads: 'full',
      confirmedComplete: false,
      showCloudAction: true,
      showJobsAction: true,
    })

    expect(assessSyncReadiness(baseInput({ jobs: [{ kind: 'upload', state: 'failed', error: 'cloud.broken' }] }))).toMatchObject({
      records: 'complete',
      uploads: 'failed',
      confirmedComplete: false,
      showCloudAction: true,
      showJobsAction: true,
    })

    expect(assessSyncReadiness(baseInput({ online: false }))).toMatchObject({
      records: 'offline',
      uploads: 'offline',
      confirmedComplete: false,
    })

    expect(assessSyncReadiness(baseInput({ expired: true }))).toMatchObject({
      records: 'expired',
      uploads: 'expired',
      confirmedComplete: false,
      needsAttention: true,
    })

    expect(assessSyncReadiness(baseInput({ sync: { at: 1_700_000_000_000, working: false, trouble: null, waiting: 0, held: 2 } }))).toMatchObject({
      records: 'incomplete',
      uploads: 'complete',
      confirmedComplete: false,
    })
  })

  test('只有记录同步和文件上传都明确完成时才确认可以安全切换', () => {
    expect(assessSyncReadiness(baseInput())).toEqual({
      records: 'complete',
      uploads: 'complete',
      confirmedComplete: true,
      needsAttention: false,
      showCloudAction: false,
      showJobsAction: false,
    })
  })

  test('准确区分全新示例书架与已有用户资料的书架', () => {
    const records = emptyRecords()
    const sample = bookRecord.parse({
      id: 'yume',
      updatedAt: 0,
      addedAt: 0,
      title: '夢十夜',
      author: '夏目漱石',
      lang: 'ja',
      explainLang: 'zh-Hans',
      chapters: ['c001'],
      look: { seed: ['#5a55a8', 36, 73], shape: 'sunny' },
      cover: { kind: 'art' },
      sample: true,
    })
    records.books.set('yume', sample)
    expect(hasPersonalLocalData(records)).toBe(false)
    expect(isOnlySampleShelf(records)).toBe(true)

    records.favorites.set(
      'fav-1',
      favoriteRecord.parse({
        id: 'fav-1',
        kind: 'word',
        lang: 'ja',
        text: '雨',
        reading: 'あめ',
        meaning: '雨',
        source: { from: 'own' },
        createdAt: 1,
        updatedAt: 1,
      }),
    )
    expect(hasPersonalLocalData(records)).toBe(true)
    expect(isOnlySampleShelf(records)).toBe(false)
  })
})
