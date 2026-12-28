import { readAddress } from '@yuibook/shared'
import Dexie from 'dexie'
/**
 * 一个账号在这台设备上用一套存储，没登录时也是一套，互相看不到。
 * 记录、内容、任务、用量、密钥、设置，名字都从 nameHere 取，换账号时一起换。
 * 最早的那一套名字后面什么都不加，所以以前存的原样还在。
 *
 * 同步用哪一台服务器也记在这里（2026-12-26）：它决定账号是谁的，两件事要一起换，也只留在这个浏览器里。
 * 这个网站自己的服务器不写出来，所以以前存的不用改。
 */
export interface Space {
  /** 接在名字后面的，最早的那一套是空的 */
  key: string
  /**
   * 账号的编号。null 是没登录时用的。
   * 不是这个网站自己的服务器上的，前面写明是哪一台：https://sync.example.com#编号。
   * 两台服务器上编号一样的是两个账号；旧版应用读到也不会把它当成自己这边的。
   */
  account: string | null
  /** 没有网络时也要写得出是谁 */
  email?: string
}
export interface Who {
  id: string
  email: string
}
export interface Spaces {
  now: string
  all: Space[]
  /** 下一套的号。只加不减，免得新的账号用上删掉的那套剩下的东西 */
  next: number
  /** 同步用哪一台服务器。没有写就是这个网站自己的 */
  server?: string
}
const defaultServer = (() => {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_YUIBOOK_SERVER?.trim()
  if (!raw) return undefined
  const parsed = readAddress(raw, false)
  return parsed.origin && parsed.origin === raw.replace(/\/+$/, '') ? parsed.origin : undefined
})()
/** 打包时写进去的服务器。没有写就是空的 */
export const builtInServer: string = defaultServer ?? ''
/** 网页有自己的服务器，空着就是它。Windows 桌面版没有，空着就是还没有选，也不能登录 */
export const hasOwnServer: boolean = !(typeof window !== 'undefined' && 'yuibookDesktop' in window)
const FIRST: Spaces = { now: '', all: [{ key: '', account: null }], next: 1, ...(defaultServer && { server: defaultServer }) }

/** 这个网站自己的服务器写作空的 */
const ownerOf = (server: string, id: string) => (server ? `${server}#${id}` : id)
/** 读出是哪一台服务器上的哪个账号。写法不对就是 null */
function readOwner(owner: string): { server: string; id: string } | null {
  if (!owner.includes('#')) return owner ? { server: '', id: owner } : null
  const [, server = '', id = ''] = /^([^#]+)#([^#]+)$/.exec(owner) ?? []
  return id && isAddress(server) ? { server, id } : null
}
const isAddress = (text: unknown): text is string => typeof text === 'string' && readAddress(text, true).origin === text

export const accountOf = (s: Spaces): string | null => s.all.find((x) => x.key === s.now)?.account ?? null
/** 现在用哪一台。登录着的看账号是哪一台的：旧版应用改过这张表时，会丢掉单独写的那一项 */
export function serverOf(s: Spaces): string {
  const owner = accountOf(s)
  return (owner && readOwner(owner)?.server) ?? s.server ?? ''
}
const labelOf = (server: string, who: Who | null) => (who ? { account: ownerOf(server, who.id), email: who.email } : { account: null })
const atServer = ({ server: _, ...rest }: Spaces, server: string): Spaces => (server ? { ...rest, server } : rest)
/** 现在这台服务器上，有没有这个账号的那一套 */
export const hasSpace = (s: Spaces, id: string): boolean => s.all.some((x) => x.account === ownerOf(serverOf(s), id))
/** 换到这个账号的那一套，没有就新开一套空的。null 是退出登录。服务器不变 */
export function enter(s: Spaces, who: Who | null): Spaces {
  const server = serverOf(s)
  const label = labelOf(server, who)
  const found = s.all.find((x) => x.account === label.account)
  if (found) return atServer({ ...s, now: found.key }, server)
  const key = `s${s.next}`
  return atServer({ ...s, now: key, all: [...s.all, { key, ...label }], next: s.next + 1 }, server)
}
/** 换一台服务器：先回到没有登录。每个账号的那一套都留着，换回来再登录就看得到 */
export const switchTo = (s: Spaces, server: string): Spaces => atServer(enter(s, null), server)
/** 第一次登录：把现在没登录时用的这一套归到这个账号，不用复制几个 GB 的录音 */
export function claim(s: Spaces, who: Who): Spaces {
  if (accountOf(s) !== null || hasSpace(s, who.id)) throw new Error('space.taken')
  return { ...s, all: s.all.map((x) => (x.key === s.now ? { ...x, ...labelOf(serverOf(s), who) } : x)) }
}
export function readSpaces(text: string | null): Spaces {
  if (text === null) return FIRST
  try {
    const s = JSON.parse(text) as Spaces
    if (
      Array.isArray(s.all) &&
      Number.isSafeInteger(s.next) &&
      s.next > 0 &&
      s.all.some((x) => x.key === s.now) &&
      s.all.some((x) => x.key === '') &&
      new Set(s.all.map((x) => x.key)).size === s.all.length &&
      new Set(s.all.map((x) => x.account)).size === s.all.length &&
      (s.server === undefined || isAddress(s.server)) &&
      s.all.every((x) => typeof x.key === 'string' && (x.key === '' || (/^s[1-9]\d*$/.test(x.key) && Number(x.key.slice(1)) < s.next)) && (x.account === null || (typeof x.account === 'string' && readOwner(x.account) !== null && typeof x.email === 'string')))
    )
      return s
  } catch {
    // 交给启动检查尝试恢复
  }
  throw new Error('space.invalid')
}

const KEY = 'yuibook.spaces'
const stored = (): Spaces => readSpaces(localStorage.getItem(KEY))
/** 页面读不到归属就停用。只有没有窗口的后台线程可以使用主页面传来的库名。 */
function localSpaces(): Spaces | null {
  try {
    return typeof window === 'undefined' && typeof localStorage === 'undefined' ? FIRST : stored()
  } catch {
    return null
  }
}
let opened = localSpaces()
/** 不能确认归属时不接触原始库。后台线程使用主页面传来的名字。 */
export const SPACE: string = opened === null ? 'blocked' : typeof localStorage === 'undefined' ? (/^s\d+$/.exec((globalThis as { name?: string }).name ?? '')?.[0] ?? '') : opened.now
export const nameHere = (name: string): string => (SPACE ? `${name}-${SPACE}` : name)
export function accountHere(): Who | null {
  const here = opened?.all.find((x) => x.key === SPACE)
  const owner = here?.account && readOwner(here.account)
  return owner ? { id: owner.id, email: here.email ?? '' } : null
}
/**
 * 这一页用哪一台服务器，空的是这个网站自己的。
 * 登录着的跟着打开时的那个账号，不看别处后来换成了什么：旧的一页不会把这个账号的东西交给新的服务器。
 */
export const serverHere = (): string => (opened ? serverOf({ ...opened, now: opened.all.some((x) => x.key === SPACE) ? SPACE : opened.now }) : '')
export const spaces = stored
/** 这个浏览器里用过的几台服务器，包括这个网站自己的 */
export const usedServers = (s: Spaces): Set<string> => new Set(['', serverOf(s), ...s.all.flatMap((x) => (x.account ? [readOwner(x.account)?.server ?? ''] : []))])
const same = (a: Spaces | null, b: Spaces) => JSON.stringify(a) === JSON.stringify(b)
export function movedElsewhere(): boolean {
  const current = localSpaces()
  // 自己换好了、正要重新打开的这一页，从浏览记录里回来时也不能再用
  return !current || !same(opened, current) || (typeof localStorage !== 'undefined' && current.now !== SPACE)
}

/** 全设备唯一的归属表。localStorage 只供页面初始化时同步选名，不能单独作为归属依据。 */
async function registry(change?: (s: Spaces) => Spaces) {
  // 老版本仅在登录后打开同步库。首次升级时不能把遗失归属的旧库当作访客。
  const legacy = (await Dexie.getDatabaseNames()).some((name) => {
    const local = /^yuibook-(sync|cloud|content|jobs|usage|vault)(?:-(s[1-9]\d*))?$/.exec(name)
    const rx = /^rxdb-dexie-yuibook-(s[1-9]\d*)--/.exec(name)
    if (!local && !rx) return false
    const key = local?.[2] ?? rx?.[1] ?? ''
    const space = opened?.all.find((s) => s.key === key)
    return !space || ((local?.[1] === 'sync' || local?.[1] === 'cloud') && !space.account)
  })
  const db = new Dexie('yuibook.registry')
  db.version(1).stores({ spaces: 'id' })
  try {
    const table = db.table<{ id: string; text: string }, string>('spaces')
    return await db.transaction('rw', table, async () => {
      const row = await table.get('current')
      if (!row && legacy) throw new Error('space.invalid')
      const saved = row ? readSpaces(row.text) : null
      const current = localSpaces()
      if (saved && (!current || !same(saved, current))) {
        if (change) throw new Error(current ? 'space.changed' : 'space.invalid')
        localStorage.setItem(KEY, JSON.stringify(saved))
        throw new Error('space.restored')
      }
      if (!current) throw new Error('space.invalid')
      if (!same(opened, current) || SPACE !== current.now) throw new Error('space.changed')
      const next = change ? change(current) : current
      if (!row || change) await table.put({ id: 'current', text: JSON.stringify(next) })
      return next
    })
  } finally {
    db.close()
  }
}
export async function verifySpace(): Promise<void> {
  if (typeof window !== 'undefined' || typeof localStorage !== 'undefined') await registry()
}
export async function changeSpace(change: (s: Spaces) => Spaces): Promise<void> {
  const next = await registry(change)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
    opened = next
  } catch {
    opened = null
    throw new Error('space.changed')
  }
}
