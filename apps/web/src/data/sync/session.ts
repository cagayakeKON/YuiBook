import { accountHere } from '../space.ts'

export const SESSION_HEADER = 'x-yuibook-session'

// 某些浏览器拒收跨站 Cookie。只为这种登录保存会话，和 AI 密钥分库，不保留明文尾号。
// 每台服务器只有一份当前登录。登录先于选定本机数据空间，不能用登录前的库名。
// 按完整 HTTPS 来源分开，连同所属账号一起加密，只有退出待确认的登录时可不核对当前账号。
interface SessionStore {
  read(server: string): Promise<string | null>
  save(server: string, value: string): Promise<void>
  remove(server: string): Promise<unknown>
}
export interface NativeSessionStore {
  save(server: string, accountId: string, token: string, space?: string): Promise<void>
  remove(server: string, space?: string): Promise<void>
  has?(server: string, space?: string): Promise<boolean>
  pauseSpace?(space: string): Promise<void>
}
interface PendingNativeSession {
  server: string
  account: string
  value: string
}

let store: SessionStore | undefined
let nativeStore: NativeSessionStore | undefined
let pendingNative: PendingNativeSession | null = null

export function installSessionStore(storage: SessionStore) {
  store = storage
}
export function installNativeSessionStore(storage: NativeSessionStore | undefined) {
  nativeStore = storage
}
export const hasNativeSessionStore = (): boolean => nativeStore !== undefined

export function stagePendingNativeSession(server: string, account: string, value: string): void {
  if (!server.startsWith('https://') || !account || !value) {
    pendingNative = null
    return
  }
  pendingNative = { server, account, value }
}

export function clearPendingNativeSession(): void {
  pendingNative = null
}

/** 选定最终数据空间后，将内存中暂存的已验证会话写入对应目标空间的原生 Keystore */
export async function commitPendingNativeSession(targetSpace: string, expectedAccountId?: string): Promise<boolean> {
  const pending = pendingNative
  if (!pending) return false
  if (expectedAccountId && pending.account !== expectedAccountId) {
    pendingNative = null
    return false
  }
  if (!nativeStore) {
    pendingNative = null
    return false
  }
  await nativeStore.save(pending.server, pending.account, pending.value, targetSpace)
  pendingNative = null
  return true
}

export async function hasNativeSessionFor(server: string, space?: string): Promise<boolean> {
  if (!nativeStore?.has || !server.startsWith('https://')) return false
  return nativeStore.has(server, space)
}

export async function pauseNativeSpace(space: string): Promise<void> {
  if (!nativeStore?.pauseSpace) return
  await nativeStore.pauseSpace(space)
}

export async function sessionFor(server: string, signingOut = false): Promise<string | null> {
  if (!store || !server.startsWith('https://')) return null
  const saved = await store.read(server)
  if (!saved) return null
  const { account, value } = JSON.parse(saved) as { account: string; value: string }
  return signingOut || account === accountHere()?.id ? value : null
}

export async function keepSession(server: string, account: string, value: string, options: { deferNative?: boolean; space?: string } = {}): Promise<void> {
  if (!store || !server.startsWith('https://') || !account || !value) throw new Error('storage.session')
  await store.save(server, JSON.stringify({ account, value }))
  if (options.deferNative) {
    stagePendingNativeSession(server, account, value)
    return
  }
  if (nativeStore) {
    try {
      await nativeStore.save(server, account, value, options.space)
    } catch (error) {
      await store.remove(server).catch(() => undefined)
      throw error
    }
  }
}

export async function keepNativeSession(server: string, account: string, value: string, space?: string): Promise<void> {
  if (!nativeStore || !server.startsWith('https://') || !account || !value) return
  await nativeStore.save(server, account, value, space)
}

export async function forgetSession(server: string, { keepNative = false, space }: { keepNative?: boolean; space?: string } = {}): Promise<void> {
  if (store && server.startsWith('https://')) await store.remove(server)
  if (!keepNative && nativeStore && server.startsWith('https://')) await nativeStore.remove(server, space)
}
