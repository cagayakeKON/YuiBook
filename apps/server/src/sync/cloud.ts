import { changedAsk, eraseBook, type FileSaved, fileSave, filesDrop, rowsAsk, rowsPush } from '@yuibook/shared'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import type { z } from 'zod'
import { Refused } from '../auth/accounts.ts'
import { type Env, read } from '../auth/routes.ts'
import type { Bell } from './bell.ts'
import type { Files } from './files.ts'
import type { Rows } from './rows.ts'

function asked<T extends z.ZodType>(c: Context, schema: T): z.output<T> {
  const ask = schema.safeParse(c.req.query())
  if (!ask.success) throw new Refused('badRequest')
  return ask.data
}
/** bytes=从-到。没有写、看不懂的给整个，超出去的是 null */
function rangeOf(header: string | undefined, size: number): { from: number; to: number } | null | 'all' {
  const [, a, b] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? []
  if (!a && !b) return 'all'
  const from = a ? Number(a) : Math.max(0, size - Number(b))
  const to = a && b ? Math.min(size, Number(b) + 1) : size
  return from < to ? { from, to } : null
}

/** 记录以外的：一行一行的，和文件 */
export function cloudRoutes(mine: MiddlewareHandler<Env>, rows: Rows, files: Files, bell: Bell) {
  const app = new Hono<Env>()
  app.get('/api/rows/changed', mine, (c) => {
    const { after, epoch } = asked(c, changedAsk)
    return c.json(rows.changed(c.get('me').id, after, epoch))
  })
  app.get('/api/rows', mine, (c) => {
    const { shelf, after, epoch } = asked(c, rowsAsk)
    return c.json(rows.pull(c.get('me').id, shelf, after, epoch))
  })
  app.post('/api/rows/push', mine, async (c) => {
    const { epoch, shelf, clear, rows: list } = await read(c, rowsPush)
    const { id } = c.get('me')
    const done = rows.push(id, epoch, shelf, clear, list)
    if (done.to > done.from) bell.ring(id)
    return c.json(done)
  })

  app.post('/api/files/erase-book', mine, async (c) => {
    const { epoch, book, files: seenFiles, rows: seenRows } = await read(c, eraseBook)
    const { id } = c.get('me')
    files.erase(id, epoch, book, seenFiles, seenRows)
    bell.ring(id)
    return c.body(null, 204)
  })
  app.get('/api/files', mine, (c) => {
    const { after, epoch } = asked(c, changedAsk)
    return c.json(files.pull(c.get('me').id, after, epoch))
  })
  app.get('/api/files/space', mine, (c) => c.json(files.space(c.get('me').id)))
  app.post('/api/files/save', mine, async (c) => {
    const file = await read(c, fileSave)
    const { id } = c.get('me')
    const done: FileSaved = files.save(id, file)
    if (done.state === 'saved' && done.seq > done.from) bell.ring(id)
    return c.json(done)
  })
  app.post('/api/files/drop', mine, async (c) => {
    const { epoch, files: list } = await read(c, filesDrop)
    const { id } = c.get('me')
    const done = files.drop(id, epoch, list)
    if (done.to > done.from) bell.ring(id)
    return c.json(done)
  })
  app.put('/api/files/parts/:hash', mine, async (c) => {
    await files.putPart(c.get('me').id, c.req.param('hash'), new Uint8Array(await c.req.arrayBuffer()), c.req.header('content-type') === 'application/gzip')
    return c.body(null, 204)
  })
  app.get('/api/files/parts/:hash', mine, async (c) => {
    const { bytes, packed } = await files.readPart(c.get('me').id, c.req.param('hash'))
    return c.body(bytes, 200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', ...(packed && { 'content-encoding': 'gzip' }) })
  })
  /** 边下边听。播放器自己来取，带不了是哪个账号，所以写在网址里 */
  app.get('/api/files/listen/:account/:seq', mine, (c) => {
    const { id } = c.get('me')
    if (c.req.param('account') !== id) throw new Refused('otherAccount')
    const file = files.listen(id, Number(c.req.param('seq')))
    if (!file) throw new Refused('notFound')
    const { size, type } = file
    const range = rangeOf(c.req.header('range'), size)
    const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'content-disposition': 'attachment' }
    if (!range) return c.body(null, 416, { ...headers, 'content-range': `bytes */${size}` })
    const { from, to } = range === 'all' ? { from: 0, to: size } : range
    return c.body(file.read(from, to), range === 'all' ? 200 : 206, { ...headers, 'content-length': String(to - from), ...(range !== 'all' && { 'content-range': `bytes ${from}-${to - 1}/${size}` }) })
  })
  return app
}
