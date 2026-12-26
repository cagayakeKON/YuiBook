import 'fake-indexeddb/auto'
import { SYNC_PROTOCOL } from '@yuibook/shared'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k === 'yuibook.spaces' ? JSON.stringify({ now: '', all: [{ key: '', account: null }], next: 1, server: 'https://sync.example.test' }) : null),
  })
})

import { createNativeSessionBridge, hasNativeVault, mirrorNativeSecret, removeNativeSecret } from '../platform/index.ts'
import { sessionStore } from '../platform/web/sessionStore.ts'
import { createVault } from '../platform/web/vault.ts'
import { signIn } from './account.ts'
import { clearPendingNativeSession, commitPendingNativeSession, installNativeSessionStore, installSessionStore, keepSession } from './sync/session.ts'

afterEach(() => {
  clearPendingNativeSession()
  installNativeSessionStore(undefined)
})
afterAll(() => {
  vi.unstubAllGlobals()
})

const server = 'https://sync.example.test'
const user = { id: 'a', email: 'a@example.test' }

describe('安卓原生会话与密钥镜像一致性', () => {
  for (const withCookie of [true, false]) {
    test(`Cookie可用=${withCookie}时登录先暂存不写访客空间，选定目标空间后再写入原生Keystore`, async () => {
      const savedCalls: { space: string; server: string; accountId: string; token: string }[] = []
      const vault = {
        putSession: async (opts: { space?: string; server: string; accountId: string; token: string }) => {
          savedCalls.push({ space: opts.space ?? '', server: opts.server, accountId: opts.accountId, token: opts.token })
          return { ok: true, version: savedCalls.length }
        },
        removeSession: async () => ({ ok: true }),
        hasSession: async () => ({ has: savedCalls.length > 0, version: 1 }),
      }
      vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { YuiBookVault: vault } } })
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        const headers = new Headers(init.headers)
        if (url === `${server}/api/server`) return Response.json({ app: 'yuibook', protocols: [SYNC_PROTOCOL], url: server, trusted: true, sessionHeader: true, site: 'cross-site' })
        if (url === `${server}/api/auth/sign-in/email` && headers.get('x-yuibook-session') === 'request') return Response.json({ user }, { headers: { 'x-yuibook-session': 'fake-only' } })
        if (url === `${server}/api/account`) return withCookie || headers.get('x-yuibook-session') === 'fake-only' ? Response.json(user) : Response.json({ problem: 'signedOut' }, { status: 401 })
        throw Error(`unexpected request: ${url}`)
      })

      installSessionStore(sessionStore)
      installNativeSessionStore(createNativeSessionBridge(''))
      expect(await signIn(user.email, 'temporary-password')).toEqual(user)
      // 决定最终空间之前不能提前把令牌写入访客空间
      expect(savedCalls).toEqual([])

      // 选定目标空间 s2 后，按明确的 targetSpace 写入原生凭据
      expect(await commitPendingNativeSession('s2', user.id)).toBe(true)
      expect(savedCalls).toEqual([{ space: 's2', server, accountId: user.id, token: 'fake-only' }])
      // 再次提交幂等无操作
      expect(await commitPendingNativeSession('s2', user.id)).toBe(false)
    })
  }

  test('原生镜像写入失败时回滚网页端会话，避免两端状态不一致', async () => {
    installSessionStore(sessionStore)
    installNativeSessionStore({
      save: async () => {
        throw new Error('keystore.failed')
      },
      remove: async () => undefined,
    })
    await expect(keepSession(server, user.id, 'tok-rollback', { space: 's1' })).rejects.toThrow('keystore.failed')
    expect(await sessionStore.read(server)).toBeNull()
  })

  test('撤销移除密钥后原生 Keystore 与网页 IndexedDB 仍一致', async () => {
    let nativeKey = false
    const vault = {
      putSecret: async () => {
        nativeKey = true
        return { ok: true, version: 1 }
      },
      removeSecret: async () => {
        nativeKey = false
        return { ok: true }
      },
    }
    vi.stubGlobal('window', { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { YuiBookVault: vault } } })

    const store = createVault('yuibook-vault-undo-test', {
      keepTail: true,
      mirror: {
        save: (service, secret) => (hasNativeVault() ? mirrorNativeSecret('s1', service, secret) : Promise.resolve()),
        remove: (service) => (hasNativeVault() ? removeNativeSecret('s1', service) : Promise.resolve()),
      },
    })
    await store.save('openrouter', 'fake-only')
    expect(nativeKey).toBe(true)

    const undo = await store.remove('openrouter')
    expect(nativeKey).toBe(false)

    await undo()
    expect(await store.read('openrouter')).toBe('fake-only')
    expect(nativeKey).toBe(true)
  })
})
