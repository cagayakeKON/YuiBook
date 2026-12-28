import { type ChildProcess, fork } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, request, type ServerResponse } from 'node:http'
import { createServer as createTls } from 'node:https'
import { type AddressInfo, connect, createServer as createPort, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { testCertificate } from './certificate.ts'
import { BOOKS, EVIL, FAR, JUMPING, PLAIN, SERVERS_DIST, SILENT, STRICT, SYNC, UPDATES } from './hosts.ts'
import { type FakeServices, SERVICE_HOSTS } from './services.ts'

/**
 * 换同步服务器的测试用的“公网”：真的 HTTPS、几个域名、几台真的同步服务，都在这台电脑上。
 * 浏览器通过这里的代理上网，每个请求发给了谁、带了什么都记下来；没有的域名一律连不上。
 */
export interface Seen {
  to: string
  method: string
  path: string
  headers: IncomingMessage['headers']
  body: string
  status: number
  /** 通知和录音：还开着 */
  open: boolean
}
/** 更新地址上的一份东西：一段字，或者磁盘上的安装包 */
export interface Hosted {
  status?: number
  body?: string
  path?: string
  /** 传到这么多就断开 */
  cut?: number
}
export const EMAIL = 'yui@example.com'
/** 各台服务器上的密码不一样，看得出有没有交错地方 */
export const PASSWORDS: Record<string, string> = { [BOOKS]: 'password of the books server', [SYNC]: 'password of the sync server', [FAR]: 'password of the far server' }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
}
/** 和 deploy/Caddyfile 一样 */
const BACKEND = /^\/(?:api|mcp|\.well-known)(?:\/|$)/
const PAGE = /^\/(?:favorites|lookup|settings|link|read\/.*)?$/

/** 正式部署时响应头里也有一份，还多一条不能嵌进别的网站。见 deploy/Dockerfile。
 * Caddy 给后台线程的脚本也写了，那样解开日语词典时开的 blob 线程会被拦住，导入停在“正在分句”。
 * 这是以前就有的，和换服务器无关，修好以前这里只给网页写。
 */
let policy = ''
const POLICY = () => {
  policy ||= `${/Content-Security-Policy" content="([^"]+)"/.exec(readFileSync(join(SERVERS_DIST, 'index.html'), 'utf8'))?.[1]?.replaceAll('&#39;', "'")}; frame-ancestors 'none'`
  return policy
}

const listen = (server: { listen(port: number, host: string, done: () => void): unknown; address(): unknown }) => new Promise<number>((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))
async function freePort(): Promise<number> {
  const probe = createPort()
  const port = await listen(probe)
  await new Promise((done) => probe.close(done))
  return port
}
const run = (args: string[], env: Record<string, string>) => fork(fileURLToPath(new URL('./childServer.ts', import.meta.url)), args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] })
const textOf = async (child: ChildProcess) => {
  let said = ''
  child.stdout?.on('data', (piece) => {
    said += piece
  })
  await new Promise((done) => child.once('close', done))
  return said
}

/** 一台真的同步服务，和正式部署的一样单独一个进程，数据在自己的临时文件夹里 */
class Service {
  readonly url: string
  readonly port: number
  private readonly env: Record<string, string>
  private readonly child: ChildProcess
  private constructor(url: string, port: number, env: Record<string, string>) {
    this.url = url
    this.port = port
    this.env = env
    this.child = run(['serve'], env)
  }
  static async start(url: string, trusts: string[]): Promise<Service> {
    const port = await freePort()
    const data = mkdtempSync(join(tmpdir(), 'yuibook-servers-'))
    const service = new Service(url, port, { YUIBOOK_URL: url, YUIBOOK_SECRET: `only for tests ${url}`.padEnd(40, '.'), YUIBOOK_DATA: data, YUIBOOK_PORT: String(port), YUIBOOK_BEHIND_PROXY: '1', YUIBOOK_TRUSTED_ORIGINS: trusts.join(',') })
    for (const end = Date.now() + 60_000; ; await new Promise((done) => setTimeout(done, 100))) {
      if (
        await fetch(`http://127.0.0.1:${port}/api/health`).then(
          (r) => r.ok,
          () => false,
        )
      )
        return service
      if (Date.now() > end) throw new Error(`测试服务器没有启动：${url}`)
    }
  }
  /** 直接问它，不经过浏览器 */
  ask(path: string, body: unknown): Promise<Response> {
    return fetch(`http://127.0.0.1:${this.port}${path}`, { method: 'POST', headers: { origin: this.url, 'content-type': 'application/json', 'x-forwarded-for': somewhere() }, body: JSON.stringify(body) })
  }
  /** 在这台服务器上运行命令拿链接 */
  async link(...args: string[]): Promise<string> {
    return /https?:\/\/\S+/.exec(await textOf(run(args, this.env)))?.[0] ?? ''
  }
  async join(email: string, password: string): Promise<void> {
    const code = (await this.link('invite')).split('#')[1]
    const reply = await this.ask('/api/links/use', { code, email, password })
    if (!reply.ok) throw new Error(`没有注册成：${reply.status}`)
  }
  /** 只给测试：让两台服务器上的账号编号一样 */
  rename(email: string, id: string): void {
    const db = new DatabaseSync(join(this.env.YUIBOOK_DATA as string, 'yuibook.db'), { enableForeignKeyConstraints: false })
    const old = this.idOf(email)
    db.prepare('DELETE FROM session WHERE userId = ?').run(old)
    db.prepare('UPDATE account SET userId = ?, accountId = ? WHERE userId = ?').run(id, id, old)
    db.prepare('UPDATE user SET id = ? WHERE id = ?').run(id, old)
    db.close()
  }
  idOf(email: string): string {
    const db = new DatabaseSync(join(this.env.YUIBOOK_DATA as string, 'yuibook.db'), { readOnly: true })
    const { id } = db.prepare('SELECT id FROM user WHERE email = ?').get(email) as { id: string }
    db.close()
    return id
  }
  async stop(): Promise<void> {
    if (this.child.exitCode === null) {
      const gone = new Promise((done) => this.child.once('exit', done))
      this.child.kill()
      await gone
    }
    rmSync(this.env.YUIBOOK_DATA as string, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
const somewhere = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join('.')}`

export class Net {
  seen: Seen[] = []
  /** 浏览器想连、但这里没有的 */
  refused: string[] = []
  /** 停了的服务器：连上就断。BOOKS 停的只是同步服务，网页还在 */
  readonly down = new Set<string>()
  /** 收到了、但一直不往后传的：服务器和路径开头 */
  readonly stuck = new Set<string>()
  /** 连不过去的服务器，请求根本没有发出去。和 down 不同，那是连上以后才断的 */
  readonly unplugged = new Set<string>()
  /** 不给写 Cookie，只能用请求头带登录 */
  noCookies = false
  readonly services = new Map<string, Service>()
  private readonly live = new Set<{ to: string; socket: Socket }>()
  private ip = somewhere()
  private also: readonly string[] = []
  private closers: (() => void)[] = []
  /** 给浏览器用的代理 */
  proxy = ''
  /** 这次证书的公钥指纹。Windows 桌面版只对这一把放行，别的证书照样要查 */
  trust = ''
  /** 桌面版更新用的说明和安装包，按路径 */
  readonly hosted = new Map<string, Hosted>()
  /** 假的 AI 服务。只有桌面版的测试真的连过来，网页测试在浏览器里就截住了 */
  ai: FakeServices | null = null

  /** also 是网页以外还要写进信任名单的来源，例如桌面版自己的 */
  static async open(also: readonly string[] = []): Promise<Net> {
    const net = new Net()
    net.also = also
    await Promise.all([net.start(BOOKS), net.start(SYNC)])
    const hosts = [BOOKS, SYNC, STRICT, FAR, PLAIN, JUMPING, SILENT, EVIL, UPDATES, ...SERVICE_HOSTS].map((url) => new URL(url).host)
    const certificate = testCertificate(hosts)
    net.trust = createHash('sha256')
      .update(new X509Certificate(certificate.cert).publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64')
    const tls = createTls(certificate, (req, res) => net.answer(req, res))
    const tlsPort = await listen(tls)
    const proxy = createServer((_, res) => res.writeHead(502).end())
    proxy.on('connect', (req, socket: Socket) => {
      const [host = '', port] = (req.url ?? '').split(':')
      socket.on('error', () => undefined)
      if (!hosts.includes(host) || port !== '443') {
        net.refused.push(req.url ?? '')
        return socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      }
      if (net.unplugged.has(`https://${host}`)) return socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      const far = connect(tlsPort, '127.0.0.1', () => {
        socket.write('HTTP/1.1 200 OK\r\n\r\n')
        far.pipe(socket).pipe(far)
      })
      far.on('error', () => socket.destroy())
      socket.on('close', () => far.destroy())
    })
    net.proxy = `http://127.0.0.1:${await listen(proxy)}`
    net.closers = [tls, proxy].map((server) => () => {
      server.close()
      if ('closeAllConnections' in server) server.closeAllConnections()
    })
    return net
  }
  /** 开一台真的服务器。STRICT 和 FAR 用到时才开 */
  async start(url: string): Promise<void> {
    if (!this.services.has(url)) this.services.set(url, await Service.start(url, url === STRICT ? [] : url === BOOKS ? [...this.also] : [BOOKS, ...this.also]))
  }
  /** 下一个测试从头开始 */
  reset(): void {
    this.seen = []
    this.refused = []
    this.down.clear()
    this.stuck.clear()
    this.unplugged.clear()
    this.hosted.clear()
    this.noCookies = false
    this.ai = null
    this.ip = somewhere()
  }
  /** 这台服务器停了。正开着的也断开 */
  cut(url: string): void {
    this.down.add(url)
    for (const { to, socket } of this.live) if (to === url) socket.destroy()
  }
  /** 拔掉网线：开着的连接断开，新的连不过去 */
  unplug(url: string): void {
    this.unplugged.add(url)
    for (const { to, socket } of this.live) if (to === url) socket.destroy()
  }
  to(url: string, path = ''): Seen[] {
    return this.seen.filter((s) => s.to === url && s.path.startsWith(path))
  }
  service(url: string): Service {
    const found = this.services.get(url)
    if (!found) throw new Error(`没有这台服务器：${url}`)
    return found
  }
  async close(): Promise<void> {
    for (const close of this.closers) close()
    await Promise.all([...this.services.values()].map((service) => service.stop()))
  }

  private answer(req: IncomingMessage, res: ServerResponse): void {
    const to = `https://${req.headers.host}`
    const path = req.url ?? '/'
    const seen: Seen = { to, method: req.method ?? '', path, headers: req.headers, body: '', status: 0, open: true }
    const line = { to, socket: req.socket as Socket }
    this.live.add(line)
    res.on('close', () => {
      seen.open = false
      this.live.delete(line)
    })
    // 应用自己的文件太多，不记
    if (to !== BOOKS || BACKEND.test(path)) this.seen.push(seen)
    if (this.down.has(to) && (to !== BOOKS || BACKEND.test(path))) {
      req.socket.destroy()
      return
    }
    if (to === UPDATES) {
      this.host(path, req, res, seen)
      return
    }
    if (SERVICE_HOSTS.includes(to)) return void this.serve(to, req, res, seen)
    if (to === SILENT || [...this.stuck].some((start) => `${to}${path}`.startsWith(start))) {
      req.resume()
      return
    }
    const say = (status: number, headers: Record<string, string>, body = '') => {
      seen.status = status
      res.writeHead(status, headers).end(body)
    }
    // 假的那几台也让跨网址读，这样拦住的是应用自己，不是浏览器
    const open = { 'access-control-allow-origin': '*', 'content-type': 'application/json' }
    const service = this.services.get(to)
    if (to === PLAIN) say(200, open, '{"ok":true}')
    else if (to === JUMPING) say(302, { ...open, location: `${EVIL}${path}` })
    else if (!service) say(200, open, '{}')
    else if (to === BOOKS && !BACKEND.test(path)) this.file(path, res)
    else this.pass(service, req, res, seen)
  }
  private async serve(to: string, req: IncomingMessage, res: ServerResponse, seen: Seen): Promise<void> {
    const pieces: Buffer[] = []
    for await (const piece of req) pieces.push(piece as Buffer)
    const reply = this.ai ? await this.ai.respond({ url: `${to}${seen.path}`, method: seen.method, key: (req.headers.authorization ?? '').split(' ')[1] ?? '', json: () => JSON.parse(Buffer.concat(pieces).toString()) }) : 'drop'
    if (reply === 'hang') return
    if (reply === 'drop') return void req.socket.destroy()
    seen.status = reply.status
    res.writeHead(reply.status, reply.headers).end(reply.body)
  }
  /** 和 GitHub 的下载一样支持从中间接着传 */
  private host(path: string, req: IncomingMessage, res: ServerResponse, seen: Seen): void {
    const { status = 200, body = '', path: file, cut } = this.hosted.get(path) ?? { status: 404 }
    seen.status = status
    if (!file || status !== 200) {
      res.writeHead(status, { 'content-type': 'application/json' }).end(body)
      return
    }
    const size = statSync(file).size
    const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0)
    seen.status = start ? 206 : 200
    res.writeHead(seen.status, { 'content-type': 'application/octet-stream', 'content-length': size - start, ...(start && { 'content-range': `bytes ${start}-${size - 1}/${size}` }) })
    const reading = createReadStream(file, { start, ...(cut && { end: cut - 1 }) })
    res.on('close', () => reading.destroy())
    reading.pipe(res, { end: !cut })
    if (cut) reading.on('end', () => setTimeout(() => res.destroy(), 200))
  }
  private pass(service: Service, req: IncomingMessage, res: ServerResponse, seen: Seen): void {
    const up = request({ host: '127.0.0.1', port: service.port, method: req.method, path: seen.path, headers: { ...req.headers, 'x-forwarded-for': this.ip, 'x-forwarded-proto': 'https' } }, (reply) => {
      seen.status = reply.statusCode ?? 0
      if (this.noCookies) delete reply.headers['set-cookie']
      res.writeHead(seen.status, reply.headers)
      reply.pipe(res)
    })
    up.on('error', () => res.destroy())
    res.on('close', () => up.destroy())
    if (/json/.test(req.headers['content-type'] ?? ''))
      req.on('data', (piece: Buffer) => {
        if (seen.body.length < 100_000) seen.body += piece.toString()
      })
    req.pipe(up)
  }
  private file(path: string, res: ServerResponse): void {
    const [name = '/'] = path.split('?')
    const file = join(SERVERS_DIST, PAGE.test(name) ? 'index.html' : name)
    if (!file.startsWith(SERVERS_DIST) || !existsSync(file)) res.writeHead(404).end()
    else res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin', 'cache-control': 'no-cache', ...(file.endsWith('.html') && { 'content-security-policy': POLICY() }) }).end(readFileSync(file))
  }
}
