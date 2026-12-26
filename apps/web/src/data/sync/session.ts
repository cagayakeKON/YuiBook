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
let store: SessionStore | undefined
export function installSessionStore(storage: SessionStore) {
  store = storage
}

export async function sessionFor(server: string, signingOut = false): Promise<string | null> {
  if (!store || !server.startsWith('https://')) return null
  const saved = await store.read(server)
  if (!saved) return null
  const { account, value } = JSON.parse(saved) as { account: string; value: string }
  return signingOut || account === accountHere()?.id ? value : null
}

export async function keepSession(server: string, account: string, value: string): Promise<void> {
  if (!store || !server.startsWith('https://') || !account || !value) throw new Error('storage.session')
  await store.save(server, JSON.stringify({ account, value }))
}

export async function forgetSession(server: string): Promise<void> {
  if (store && server.startsWith('https://')) await store.remove(server)
}
