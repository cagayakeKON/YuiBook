import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { writeWhole } from './disk.ts'
import { DESKTOP_SERVICES, type DesktopService } from './shared.ts'

/** 系统的加密。Windows 上是当前用户的 DPAPI */
export interface Cipher {
  ready(): Promise<boolean>
  lock(text: string): Promise<Uint8Array>
  open(data: Buffer): Promise<string>
  /** 加密用的那把钥匙已经写到磁盘上。没有写好就结束的话，存下的东西再也解不开 */
  settled(): Promise<void>
}

const secret = z.object({ space: z.string(), service: z.enum(DESKTOP_SERVICES), value: z.string(), revision: z.number() })
const session = z.object({
  handle: z.string(),
  /** 登录好了、还没有定放在哪一套里的是 null，不写进文件 */
  space: z.string().nullable(),
  server: z.string(),
  account: z.string(),
  value: z.string(),
  /** 浏览器没有留下 Cookie，前台的请求也要靠它 */
  fallback: z.boolean(),
  revision: z.number(),
})
type Secret = z.infer<typeof secret>
type Session = z.infer<typeof session>
const file = z.object({ version: z.literal(1), revision: z.number(), secrets: z.array(secret), sessions: z.array(session) })

/** 刚登录、还没有说是谁的，最多留这么久 */
const FRESH = 10 * 60_000

/**
 * AI 密钥和备用登录。只在主进程里有明文，整个文件一起加密。
 * 密钥按“哪一套存储、哪家服务”分开；登录按“哪一套存储、哪台服务器、哪个账号”分开。
 * 系统不能加密时一律报错，不退回明文。
 */
export async function openSecrets(path: string, cipher: Cipher, now: () => number = Date.now) {
  let revision = 0
  let secrets: Secret[] = []
  let sessions: Session[] = []
  let broken = false
  const ready = await cipher.ready().catch(() => false)
  const issued = new Map<string, { server: string; value: string; at: number }>()
  const removed = new Map<string, Secret>()

  if (ready && existsSync(path)) {
    try {
      ;({ revision, secrets, sessions } = file.parse(JSON.parse(await cipher.open(readFileSync(path)))))
    } catch {
      // 换了 Windows 用户或者重装系统以后解不开。不覆盖，由用户重新填写时再写新的
      broken = true
    }
  }
  function load() {
    if (!ready) throw new Error('storage.encryption')
    if (broken) throw new Error('storage.secrets')
  }
  /** 登录读不出来就当作没有：那时只能靠 Cookie，或者重新登录 */
  const readable = () => {
    try {
      load()
      return true
    } catch {
      return false
    }
  }
  let writing: Promise<unknown> = Promise.resolve()
  /** 一次一个，按先后写。写好了才换掉手里的，也才回答网页 */
  function change(next: () => { secrets?: Secret[]; sessions?: Session[] } | null): Promise<void> {
    const mine = writing.then(async () => {
      const wanted = next()
      if (!wanted) return
      const now = { secrets, sessions, ...wanted }
      const version = revision + 1
      const locked = await cipher.lock(JSON.stringify({ version: 1, revision: version, secrets: now.secrets, sessions: now.sessions.filter((s) => s.space !== null) }))
      await cipher.settled()
      writeWhole(path, locked)
      revision = version
      ;({ secrets, sessions } = now)
    })
    writing = mine.catch(() => undefined)
    return mine
  }
  const isSecret = (space: string, service: DesktopService) => (s: Secret) => s.space === space && s.service === service

  return {
    ready,
    keys: {
      tails(space: string): Partial<Record<DesktopService, string>> {
        load()
        return Object.fromEntries(secrets.filter((s) => s.space === space).map((s) => [s.service, s.value.slice(-4)]))
      },
      async save(space: string, service: DesktopService, value: string) {
        if (!ready) throw new Error('storage.encryption')
        await change(() => ({ secrets: [...secrets.filter((s) => !isSecret(space, service)(s)), { space, service, value, revision: revision + 1 }] }))
        // 原来的解不开：重新填写就是用户同意换成新的
        broken = false
      },
      /** 返回一个记号，这次打开期间可以撤销 */
      async remove(space: string, service: DesktopService): Promise<string> {
        if (!ready) throw new Error('storage.encryption')
        const undo = randomUUID()
        await change(() => {
          const old = secrets.find(isSecret(space, service))
          if (old) removed.set(undo, old)
          return { secrets: secrets.filter((s) => s !== old) }
        })
        // 解不开的那一份，用户按了断开就换成空的
        broken = false
        return undo
      },
      async restore(space: string, service: DesktopService, undo: string) {
        load()
        const old = removed.get(undo)
        removed.delete(undo)
        if (!old || !isSecret(space, service)(old)) return
        await change(() => (secrets.some(isSecret(space, service)) ? null : { secrets: [...secrets, { ...old, revision: revision + 1 }] }))
      },
      read(space: string, service: DesktopService): { value: string; revision: number } | null {
        load()
        return secrets.find(isSecret(space, service)) ?? null
      },
    },
    sessions: {
      /** 登录的回答里刚拿到的，网页只看到记号 */
      issue(server: string, value: string): string {
        for (const [handle, one] of issued) if (now() - one.at > FRESH) issued.delete(handle)
        const handle = `session-${randomUUID()}`
        issued.set(handle, { server, value, at: now() })
        return handle
      },
      /** 浏览器没有留下 Cookie：前台也用它。还没有定放在哪一套里 */
      async hold(server: string, account: string, handle: string) {
        load()
        const isAt = (s: Session) => s.handle === handle && s.server === server && s.account === account
        if (sessions.some(isAt)) return change(() => ({ sessions: sessions.map((s) => (isAt(s) ? { ...s, fallback: true } : s)) }))
        const fresh = issued.get(handle)
        if (!fresh || fresh.server !== server) throw new Error('storage.session')
        // 只放在内存里。也排在正在写的后面，免得被它换回去
        writing = writing.then(() => {
          sessions = [...sessions.filter((s) => s.space !== null || s.server !== server), { handle, space: null, server, account, value: fresh.value, fallback: true, revision: revision + 1 }]
        })
        await writing
      },
      /** 定下来了：这个账号在这一套里用它。后台传输也用它 */
      async bind(space: string, server: string, account: string, handle: string) {
        load()
        const known = sessions.find((s) => s.handle === handle && s.server === server)
        const fresh = issued.get(handle)
        if (known ? known.account !== account : fresh?.server !== server) throw new Error('storage.session')
        const next: Session = { handle, space, server, account, value: known?.value ?? (fresh?.value as string), fallback: known?.fallback ?? false, revision: revision + 1 }
        await change(() => ({ sessions: [...sessions.filter((s) => s.server !== server || (s.space !== space && s.space !== null)), next] }))
        issued.delete(handle)
      },
      /** keepBackground：Cookie 能用了，只收回前台的那一份 */
      async drop(server: string, space: string, keepBackground: boolean) {
        if (!readable()) return
        const mine = (s: Session) => s.server === server && (s.space === space || s.space === null)
        await change(() => {
          if (!sessions.some(mine)) return null
          return { sessions: keepBackground ? sessions.filter((s) => !(s.server === server && s.space === null)).map((s) => (mine(s) ? { ...s, fallback: false } : s)) : sessions.filter((s) => !mine(s)) }
        })
      },
      /** 前台要用的。Cookie 能用时返回 null */
      find(space: string, server: string): { account: string; handle: string } | null {
        if (!readable()) return null
        const s = sessions.find((one) => one.server === server && one.fallback && one.space === null) ?? sessions.find((one) => one.server === server && one.fallback && one.space === space)
        return s ? { account: s.account, handle: s.handle } : null
      },
      background(space: string, server: string): Session | null {
        if (!readable()) return null
        return sessions.find((s) => s.server === server && s.space === space) ?? null
      },
      /** 记号换成真的。服务器对不上，或者是别的一套里的，就没有 */
      value(space: string, server: string, handle: string): string | null {
        const fresh = issued.get(handle)
        if (fresh) return fresh.server === server ? fresh.value : null
        if (!readable()) return null
        return sessions.find((s) => s.handle === handle && s.server === server && (s.space === space || s.space === null))?.value ?? null
      },
    },
  }
}
export type Secrets = Awaited<ReturnType<typeof openSecrets>>
