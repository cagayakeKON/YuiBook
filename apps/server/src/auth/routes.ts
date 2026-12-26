import { HEADERS, linkCode, linkUse, type Problem } from '@yuibook/shared'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import type { z } from 'zod'
import { type Accounts, type Me, Refused } from './accounts.ts'
import type { Auth } from './index.ts'

export type Env = { Variables: { me: Me } }

/** Better Auth 的接口有几十个，只开用得到的 */
const OPEN = ['/api/auth/sign-in/email', '/api/auth/sign-out', '/api/auth/change-password']

/** 把 Better Auth 的说法换成我们的，应用只认一种 */
async function whyNot(reply: Response): Promise<Problem> {
  const { code } = (await reply.json()) as { code?: string }
  if (code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'INVALID_PASSWORD') return 'wrong'
  return reply.status === 401 ? 'signedOut' : 'badRequest'
}

/** 只有 JSON 语法错误由各接口按协议拒绝。读取请求本身出错时交给应用处理。 */
export async function requestJson(c: Context): Promise<unknown> {
  const text = await c.req.text()
  try {
    return JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

export async function read<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const body = schema.safeParse(await requestJson(c))
  if (!body.success) throw new Refused('badRequest')
  return body.data
}

/** 要登录才能用。每个要登录的接口都经过这里 */
export const signedInOnly =
  (auth: Auth, accounts: Accounts): MiddlewareHandler<Env> =>
  async (c, next) => {
    const { headers, response } = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true })
    if (!response) throw new Refused('signedOut')
    const { user, session } = response
    const wanted = c.req.header(HEADERS.account)
    if (wanted && wanted !== user.id) throw new Refused('otherAccount')
    const me: Me = { id: user.id, email: user.email, admin: user.admin === true, session: session.id }
    accounts.touch(me)
    c.set('me', me)
    await next()
    // 在用就自动延长：新的 Cookie 要交还给浏览器
    for (const cookie of headers.getSetCookie()) c.header('set-cookie', cookie, { append: true })
  }

export function accountRoutes(auth: Auth, accounts: Accounts, mine: MiddlewareHandler<Env>) {
  const app = new Hono<Env>()
  for (const path of OPEN)
    app.post(path, async (c) => {
      const out = path.endsWith('/sign-out')
      const change = path.endsWith('/change-password')
      const current = out || change ? await auth.api.getSession({ headers: c.req.raw.headers }) : null
      const wanted = c.req.header(HEADERS.account)
      if (current && wanted && current.user.id !== wanted) throw new Refused('otherAccount')
      let request = c.req.raw
      if (change) {
        if (!current) throw new Refused('signedOut')
        const body = await requestJson(c)
        if (!body || typeof body !== 'object') throw new Refused('badRequest')
        const headers = new Headers(request.headers)
        headers.delete('content-length')
        headers.set('content-type', 'application/json')
        request = new Request(request.url, { method: 'POST', headers, body: JSON.stringify({ ...body, revokeOtherSessions: true }) })
      }
      const reply = await auth.handler(request)
      if (out && current && reply.ok && accounts.isIn({ id: current.user.id, email: current.user.email, admin: false, session: current.session.id })) throw new Refused('broken')
      if (reply.ok) return reply
      throw new Refused(reply.status === 429 ? 'tooFast' : reply.status >= 500 ? 'broken' : await whyNot(reply))
    })

  app.post('/api/links/check', async (c) => c.json(accounts.linkInfo((await read(c, linkCode)).code)))
  app.post('/api/links/use', async (c) => {
    const { code, email, password } = await read(c, linkUse)
    const used = await accounts.useLink(code, email, password)
    return auth.api.signInEmail({ body: { email: used, password }, headers: c.req.raw.headers, asResponse: true })
  })

  app.get('/api/account', mine, (c) => c.json(accounts.view(c.get('me'))))
  app.delete('/api/account/devices/:id', mine, (c) => {
    accounts.signOutDevice(c.get('me'), c.req.param('id'))
    return c.body(null, 204)
  })

  const admin: MiddlewareHandler<Env> = async (c, next) => {
    if (!c.get('me').admin) throw new Refused('notAdmin')
    await next()
  }
  app.get('/api/people', mine, admin, (c) => c.json(accounts.people()))
  app.post('/api/people/:id/reset', mine, admin, (c) => c.json(accounts.resetLink({ id: c.req.param('id') })))
  app.post('/api/invites', mine, admin, (c) => c.json(accounts.invite()))
  app.delete('/api/invites/:id', mine, admin, (c) => {
    accounts.removeInvite(c.req.param('id'))
    return c.body(null, 204)
  })
  return app
}
