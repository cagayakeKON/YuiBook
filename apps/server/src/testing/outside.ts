import { Client, type OAuthClientProvider, type OAuthDiscoveryState, type OAuthTokens, type StoredOAuthClientInformation, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client'
import type { AppScope } from '@yuibook/shared'
import { type Device, type Server, URL_HERE } from './device.ts'

export const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
export const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect'
export const GEMINI = 'https://oauth-redirect.googleusercontent.com/r/user_provided_mcp'

// 认证库的内存限流跨测试实例共享，每个模拟客户端使用独立地址。
let connections = 0
/** 外面的一个应用（Claude、ChatGPT、Gemini），用官方的客户端走完整的授权 */
export class Outside implements OAuthClientProvider {
  known: StoredOAuthClientInformation | undefined
  saved: OAuthTokens | undefined
  asking: URL | null = null
  private readonly ip = `10.1.${++connections >> 8}.${connections & 255}`
  private verifier = ''
  private found: OAuthDiscoveryState | undefined
  readonly redirectUrl: string
  readonly clientMetadata
  readonly clientMetadataUrl?: string
  private readonly server: Server
  private client: Client | null = null

  constructor(server: Server, name: string, redirect: string, { url, keys }: { url?: string; keys?: { id: string; secret: string } } = {}) {
    this.server = server
    this.redirectUrl = redirect
    this.clientMetadata = { client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }
    if (url) this.clientMetadataUrl = url
    if (keys) this.known = { client_id: keys.id, client_secret: keys.secret }
  }
  state = () => 'state-1'
  clientInformation = () => this.known
  saveClientInformation(known: StoredOAuthClientInformation) {
    this.known = known
  }
  tokens = () => this.saved
  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens
  }
  redirectToAuthorization(url: URL) {
    this.asking = url
  }
  saveCodeVerifier(verifier: string) {
    this.verifier = verifier
  }
  codeVerifier = () => this.verifier
  saveDiscoveryState(found: OAuthDiscoveryState) {
    this.found = found
  }
  discoveryState = () => this.found

  /** 外面的应用从自己的服务器发来，没有 Cookie，也没有 Origin */
  fetch = async (url: string | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    headers.set('x-forwarded-for', this.ip)
    return this.server.app.request(String(url), { ...init, headers })
  }
  private transport = () => new StreamableHTTPClientTransport(new URL(`${URL_HERE}/mcp`), { authProvider: this, fetch: this.fetch })

  /** 用户在这台设备上点允许。返回跳回去的网址 */
  async allowedOn(device: Device, scopes: readonly AppScope[]): Promise<URL> {
    const { asking } = this
    if (!asking) throw new Error('还没有来问')
    const page = await device.send('GET', asking.pathname + asking.search)
    const query = new URL(page.headers.get('location') ?? '', URL_HERE).search.slice(1)
    const asked = await device.send('POST', '/api/apps/ask', { query })
    if (asked.status !== 200) throw new Error(`无法查看权限：${asked.body.problem}`)
    const answer = await device.send('POST', '/api/apps/answer', { query, allow: true, scopes, revision: asked.body.revision, enable: !asked.body.open })
    if (answer.status !== 200) throw new Error(`没有同意成：${answer.body.problem}`)
    return new URL(answer.body.url)
  }
  /** 只走到跳转授权这一步。网络、登记等故障必须让测试看到。 */
  async begin(device: Device) {
    await device.send('POST', '/api/apps/open', { open: true })
    this.asking = null
    const first = this.transport()
    await new Client({ name: 'test', version: '1' }).connect(first).catch((error) => {
      if (!(error instanceof UnauthorizedError) || !this.asking) throw error
    })
    return first
  }
  /** 从头连上：被拒绝、看说明、登记、同意、换令牌 */
  async connect(device: Device, scopes: readonly AppScope[] = ['records:read', 'records:add']): Promise<Client> {
    const first = await this.begin(device)
    const back = await this.allowedOn(device, scopes)
    await first.finishAuth(back.searchParams)
    return this.reconnect()
  }
  async reconnect(): Promise<Client> {
    this.client = new Client({ name: 'test', version: '1' })
    await this.client.connect(this.transport())
    return this.client
  }
  /** 用一个工具，拿回它说的 */
  async use(name: string, input: Record<string, unknown> = {}) {
    if (!this.client) throw new Error('还没有连上')
    const { content, isError, structuredContent } = (await this.client.callTool({ name, arguments: input })) as { content: { text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> }
    const text = content[0]?.text ?? ''
    // biome-ignore lint/suspicious/noExplicitAny: 测试里直接看它回答了什么
    const said: any = /^[[{]/.test(text) ? JSON.parse(text) : text
    return { said, wrong: isError === true, structuredContent }
  }
  tools = async () => (await this.client?.listTools())?.tools ?? []
}
