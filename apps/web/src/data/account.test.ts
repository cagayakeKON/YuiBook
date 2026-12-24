import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { giveUp, settle, startEmpty } from './account.ts'
import { dataStore } from './index.ts'

test('取消登录未能退出时提醒一次，服务器确认已退出时保持安静', async () => {
  diagnostics.open('account')
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('{"problem":"signedOut"}', { status: 401 }))
      .mockRejectedValueOnce(Error('private detail')),
  )
  try {
    await giveUp()
    expect(diagnostics.notices.getState()).toHaveLength(0)
    await giveUp()
    expect(diagnostics.notices.getState()).toMatchObject([{ area: 'account', code: 'account.signout' }])
    expect(JSON.parse(diagnostics.export()).events).toEqual([expect.objectContaining({ area: 'network', code: 'offline' })])
    expect(diagnostics.export()).not.toContain('private detail')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('访客仅查过一个词也要确认，不把查询静默交给账号', async () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem })
  try {
    dataStore.write([{ collection: 'lookups', id: 'l', record: { id: 'l', v: 1, updatedAt: 1, lang: 'ja', query: '女', meaning: '', ref: { type: 'word', lang: 'ja', lemma: '女' } } }])
    const result = await settle({ id: 'member', email: 'a@example.com' })
    expect(result).toMatchObject({ books: 0, favorites: 0, personal: true })
    expect(setItem).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('不能存盘时切换账号不更换归属也不刷新', async () => {
  const assign = vi.fn()
  const setItem = vi.fn()
  vi.stubGlobal('location', { assign })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem })
  try {
    const { emptyRecords } = await import('./db/index.ts')
    await dataStore.open({
      load: async () => emptyRecords(),
      save: async () => {
        throw new Error('full')
      },
      read: async () => [],
      onChange: () => () => undefined,
      close: async () => undefined,
    })
    dataStore.write([{ collection: 'notes', id: 'n', record: { id: 'n', text: 'local', v: 1, updatedAt: 1 } }])
    await expect(startEmpty({ id: 'b', email: 'b@test.com' })).rejects.toThrow('storage.unsaved')
    expect(setItem).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})
