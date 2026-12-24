import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'
import { serverEnv } from '../fakes/serverEnv.ts'

const HERE = serverEnv.YUIBOOK_URL
export const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'only-for-tests-'.repeat(4)

/**
 * 外面的一个 AI（Claude 这些），从它自己的服务器来连我们的。
 * 协议的每一种情况在 apps/server 里用官方客户端测过，这里只走一遍用户看得到的。
 */
export class Outside {
  private token = ''
  private readonly keys: { id: string; secret: string }
  private readonly redirect: string
  private constructor(keys: { id: string; secret: string }, redirect: string) {
    this.keys = keys
    this.redirect = redirect
  }
  /** 登记。用登录着的那一页手动登记，不占“一分钟最多几个” */
  static async register(page: Page, name = 'Claude', redirect = CLAUDE): Promise<Outside> {
    const keys = await page.evaluate(async (body) => {
      await fetch('/api/apps/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"open":true}' })
      return (await fetch('/api/apps/manual', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).json()
    }, JSON.stringify({ name, redirect }))
    return new Outside(keys, redirect)
  }
  /** 它让浏览器打开的网址 */
  get address(): string {
    const ask = { client_id: this.keys.id, redirect_uri: this.redirect, response_type: 'code', state: 'abc', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(VERIFIER).digest('base64url') }
    return `/api/auth/oauth2/authorize?${new URLSearchParams(ask)}`
  }
  /** 它的网站是假的，只接住跳回去的网址 */
  async listen(page: Page): Promise<void> {
    await page.route(`${new URL(this.redirect).origin}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<title>ok</title>' }))
  }
  /** 浏览器跳回来以后，换令牌 */
  async finish(page: Page): Promise<void> {
    await page.waitForURL(`${this.redirect}?*`)
    const code = new URL(page.url()).searchParams.get('code') ?? ''
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this.redirect, code_verifier: VERIFIER, resource: `${HERE}/mcp` })
    const reply = await fetch(`${HERE}/api/auth/oauth2/token`, { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${this.keys.id}:${this.keys.secret}`).toString('base64')}` }, body })
    this.token = ((await reply.json()) as { access_token: string }).access_token
  }
  /** 用一个工具。返回状态码 */
  async use(name: string, input: object): Promise<number> {
    const headers = { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
    const reply = await fetch(`${HERE}/mcp`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) })
    await reply.text()
    return reply.status
  }
  save = (...words: string[]) => this.use('favorites_add', { items: words.map((text) => ({ language: 'ja', text, meaning: '意思' })) })
}
