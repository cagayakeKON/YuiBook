import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Account, HEADERS } from '@yuibook/shared'
import { createApp } from '../app.ts'
import type { FetchApp } from '../auth/index.ts'
import { openDb } from '../db/index.ts'

export const URL_HERE = 'https://yui.test'
export const PASSWORD = 'correct horse battery'

/** 真的服务器，数据库放在内存里。传过文件的，最后要 close，临时文件夹才会删掉 */
export async function startServer(fetchApp?: FetchApp, space = 1024 ** 3, { url = URL_HERE, trustedOrigins = [] as string[] } = {}) {
  const db = openDb(':memory:')
  const data = join(tmpdir(), `yuibook-test-${crypto.randomUUID()}`)
  const made = await createApp(db, { url, secret: 's'.repeat(40), data, space, behindProxy: true, appSites: [], trustedOrigins }, fetchApp)
  const close = () => {
    db.close()
    rmSync(data, { recursive: true, force: true })
  }
  return { db, data, url, close, ...made }
}
export type Server = Awaited<ReturnType<typeof startServer>>
export const codeOf = (link: { url: string }): string => link.url.split('#')[1] ?? ''

let devices = 0
/** 一台设备：自己存着 Cookie，像浏览器一样带上来源 */
export class Device {
  cookies = new Map<string, string>()
  readonly ip = `10.0.${++devices >> 8}.${devices & 255}`
  readonly server: Server
  readonly kind: string
  /** 应用在哪个网址上打开的 */
  readonly site: string
  constructor(server: Server, kind = 'ipad', site = server.url) {
    this.server = server
    this.kind = kind
    this.site = site
  }
  /** 不解开的回答：下载、听录音用 */
  async ask(method: string, path: string, body?: string | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}): Promise<Response> {
    const reply = await this.server.app.request(`${this.server.url}${path}`, {
      method,
      headers: { origin: this.site, 'x-forwarded-for': this.ip, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), [HEADERS.device]: this.kind, ...headers },
      ...(body !== undefined && { body }),
    })
    for (const line of reply.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? []
      if (!name) continue
      if (value && !/max-age=0/i.test(line)) this.cookies.set(name, value)
      else this.cookies.delete(name)
    }
    return reply
  }
  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const reply = await this.ask(method, path, body === undefined ? undefined : JSON.stringify(body), { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers })
    const text = await reply.text()
    return { status: reply.status, headers: reply.headers, body: text ? JSON.parse(text) : null }
  }
  signIn = (email: string, password = PASSWORD) => this.send('POST', '/api/auth/sign-in/email', { email, password })
  useLink = (code: string, email?: string, password = PASSWORD) => this.send('POST', '/api/links/use', { code, email, password })
  account = async () => (await this.send('GET', '/api/account')).body as Account
}
/** 用邀请链接建一个账号，这台设备已经登录 */
export async function joined(server: Server, email: string, { admin = false, kind = 'ipad' } = {}) {
  const device = new Device(server, kind)
  const { status } = await device.useLink(codeOf(server.accounts.invite(admin)), email)
  if (status !== 200) throw new Error(`没有注册成：${status}`)
  return device
}
