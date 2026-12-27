import { pullAsk, pushAsk, quoteRequest, type Rung } from '@yuibook/shared'
import { Hono, type MiddlewareHandler } from 'hono'
import { streamSSE } from 'hono/streaming'
import { type Accounts, Refused } from '../auth/accounts.ts'
import { type Env, read } from '../auth/routes.ts'
import { report } from '../errors.ts'
import type { Bell } from './bell.ts'
import type { Files } from './files.ts'
import type { Records } from './records.ts'
import type { Rows } from './rows.ts'

/** 隔这么久说一声还在，不然中间的设备会把没有动静的连接断掉。也趁这时看看登录还在不在 */
const HEARTBEAT = 25_000

export function syncRoutes(mine: MiddlewareHandler<Env>, accounts: Accounts, { records, rows, files }: { records: Records; rows: Rows; files: Files }, bell: Bell) {
  const app = new Hono<Env>()
  app.get('/api/sync/pull', mine, (c) => {
    const ask = pullAsk.safeParse(c.req.query())
    if (!ask.success) throw new Refused('badRequest')
    return c.json(records.pull(c.get('me').id, ask.data.after, ask.data.epoch))
  })
  app.post('/api/sync/quotes/reserve', mine, async (c) => {
    const request = await read(c, quoteRequest)
    const { id } = c.get('me')
    const result = records.reserveQuote(id, request, Date.now())
    if (result.granted) bell.ring(id)
    return c.json(result)
  })
  app.post('/api/sync/push', mine, async (c) => {
    const { epoch, changes } = await read(c, pushAsk)
    const { id } = c.get('me')
    const done = records.push(id, epoch, changes, Date.now())
    if (done.to > done.from) bell.ring(id)
    return c.json(done)
  })
  /** 一直开着，只说“三种各变到第几号了”。设备拿它和自己的比，不一样才来拉 */
  app.get('/api/sync/stream', mine, (c) => {
    const me = c.get('me')
    return streamSSE(c, async (stream) => {
      let wake = () => {}
      const off = bell.listen(me.id, () => wake())
      stream.onAbort(() => wake())
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        let sent = ''
        // 一台设备退出了，它的连接也要断
        while (!stream.aborted && accounts.isIn(me)) {
          accounts.touch(me)
          const now = JSON.stringify({ records: records.lastOf(me.id), rows: rows.topOf(me.id), files: files.topOf(me.id) } satisfies Rung)
          const rung = new Promise<void>((done) => {
            wake = done
            timer = setTimeout(done, HEARTBEAT)
          })
          if (now === sent) await stream.write(': still here\n\n')
          else await stream.writeSSE({ data: now })
          sent = now
          await rung
          clearTimeout(timer)
        }
      } catch (error) {
        // SSE 的响应已经开始。关闭连接让设备重连，避免框架直接打印异常。
        report('sync.stream', error)
      } finally {
        clearTimeout(timer)
        off()
      }
    })
  })
  return app
}
