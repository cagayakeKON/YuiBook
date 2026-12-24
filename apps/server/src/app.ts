import { join } from 'node:path'
import { PART, type Problem, PUSH_MAX } from '@yuibook/shared'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { routePath } from 'hono/route'
import { secureHeaders } from 'hono/secure-headers'
import { appsIn } from './apps/apps.ts'
import { appRoutes, OUTSIDE } from './apps/routes.ts'
import { accountsIn, Refused } from './auth/accounts.ts'
import { createAuth, type FetchApp, IP_HEADER } from './auth/index.ts'
import { linksIn } from './auth/links.ts'
import { accountRoutes, type Env, signedInOnly } from './auth/routes.ts'
import type { Config } from './config.ts'
import type { Db } from './db/index.ts'
import { report } from './errors.ts'
import { changesIn } from './mcp/changes.ts'
import { createBell } from './sync/bell.ts'
import { cloudRoutes } from './sync/cloud.ts'
import { filesIn } from './sync/files.ts'
import { RecordTooLarge, recordsIn } from './sync/records.ts'
import { syncRoutes } from './sync/routes.ts'
import { rowsIn } from './sync/rows.ts'

const STATUS: Record<Problem, 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429 | 500> = { signedOut: 401, otherAccount: 409, wrong: 401, tooFast: 429, link: 410, taken: 409, restart: 409, full: 413, notAdmin: 403, notFound: 404, badRequest: 400, broken: 500 }
const refuse = (c: Context, problem: Problem) => c.json({ problem }, STATUS[problem])

type Limit = ReturnType<typeof bodyLimit>
/** 从哪里连过来的，只用来限制试密码的次数。前面有 Caddy 时，它写在最后一个 */
const cameFrom = (c: Context, behindProxy: boolean): string => (behindProxy ? c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() : undefined) ?? (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ?? ''

export async function createApp(db: Db, config: Omit<Config, 'port'>, fetchApp?: FetchApp) {
  const auth = await createAuth(db, config, fetchApp)
  const links = linksIn(db, config.url)
  const bell = createBell()
  const records = recordsIn(db)
  const rows = rowsIn(db)
  const files = filesIn(db, join(config.data, 'files'), config.space)
  const changes = changesIn(db, records, bell)
  const apps = appsIn(db, config.url, changes)
  const accounts = accountsIn(db, auth, links, bell, apps)
  const mine = signedInOnly(auth, accounts)
  const atMost = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => refuse(c, 'badRequest') })
  const [small, middle, big, part] = [64 * 1024, 1024 * 1024, PUSH_MAX, PART + 1024].map(atMost) as [Limit, Limit, Limit, Limit]
  const sizes: Record<string, Limit> = { '/mcp': middle, '/api/sync/push': big, '/api/rows/push': big, '/api/files/save': middle, '/api/files/drop': middle }

  const app = new Hono<Env>()
  app.use(secureHeaders({ xFrameOptions: 'DENY' }))
  app.use((c, next) => (c.req.path.startsWith('/api/files/parts/') ? part : (Object.hasOwn(sizes, c.req.path) && sizes[c.req.path]) || small)(c, next))
  app.use(async (c, next) => {
    const outside = OUTSIDE.includes(c.req.path)
    // 会改东西的，只收自己网页发来的。别的网站能让浏览器带着 Cookie 发请求，但改不了 Origin
    if (!outside && !['GET', 'HEAD'].includes(c.req.method) && c.req.header('origin') !== config.url) return refuse(c, 'badRequest')
    const headers = new Headers(c.req.raw.headers)
    // 外面的应用用的那几个只认令牌，带了 Cookie 也当没有，别的网站借不到用户的登录
    if (outside) for (const name of ['cookie', 'origin']) headers.delete(name)
    headers.set(IP_HEADER, cameFrom(c, config.behindProxy))
    c.req.raw = new Request(c.req.raw, { headers })
    await next()
    c.header('cache-control', 'no-store')
  })
  app.get('/api/health', (c) => c.json({ ok: true }))
  app.route('/', accountRoutes(auth, accounts, mine))
  app.route('/', syncRoutes(mine, accounts, { records, rows, files }, bell))
  app.route('/', cloudRoutes(mine, rows, files, bell))
  app.route('/', appRoutes({ auth, apps, records, files, changes, mine, url: config.url, appSites: config.appSites }))
  app.notFound((c) => refuse(c, 'notFound'))
  app.onError((e, c) => {
    if (e instanceof RecordTooLarge) return c.json({ problem: e.problem, rejected: e.rejected }, STATUS[e.problem])
    if (e instanceof Refused) return refuse(c, e.problem)
    // 只记是哪里出错，不记请求里的内容
    report(`${c.req.method} ${routePath(c)}`, e)
    return refuse(c, 'broken')
  })
  return { app, accounts, files }
}
