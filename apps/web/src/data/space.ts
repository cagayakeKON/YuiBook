import Dexie from 'dexie'
/**
 * 一个账号在这台设备上用一套存储，没登录时也是一套，互相看不到。
 * 记录、内容、任务、用量、密钥、设置，名字都从 nameHere 取，换账号时一起换。
 * 最早的那一套名字后面什么都不加，所以以前存的原样还在。
 */
export interface Space {
  /** 接在名字后面的，最早的那一套是空的 */
  key: string
  /** 账号的编号。null 是没登录时用的 */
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
}
const FIRST: Spaces = { now: '', all: [{ key: '', account: null }], next: 1 }

export const accountOf = (s: Spaces): string | null => s.all.find((x) => x.key === s.now)?.account ?? null
const labelOf = (who: Who | null) => (who ? { account: who.id, email: who.email } : { account: null })
/** 有没有这个账号的那一套 */
export const hasSpace = (s: Spaces, id: string): boolean => s.all.some((x) => x.account === id)
/** 换到这个账号的那一套，没有就新开一套空的。null 是退出登录 */
export function enter(s: Spaces, who: Who | null): Spaces {
  const found = s.all.find((x) => x.account === (who?.id ?? null))
  if (found) return { ...s, now: found.key }
  const key = `s${s.next}`
  return { now: key, all: [...s.all, { key, ...labelOf(who) }], next: s.next + 1 }
}
/** 第一次登录：把现在没登录时用的这一套归到这个账号，不用复制几个 GB 的录音 */
export function claim(s: Spaces, who: Who): Spaces {
  if (accountOf(s) !== null || hasSpace(s, who.id)) throw new Error('space.taken')
  return { ...s, all: s.all.map((x) => (x.key === s.now ? { ...x, ...labelOf(who) } : x)) }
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
      s.all.every((x) => typeof x.key === 'string' && (x.key === '' || (/^s[1-9]\d*$/.test(x.key) && Number(x.key.slice(1)) < s.next)) && (x.account === null || (typeof x.account === 'string' && x.account.length > 0 && typeof x.email === 'string')))
    )
      return s
  } catch {
    // 交给启动检查尝试恢复
  }
  throw new Error('space.invalid')
}

const KEY = 'yuibook.spaces'
const stored = (): Spaces => readSpaces(localStorage.getItem(KEY))
function initial(): Spaces | null {
  try {
    return typeof localStorage === 'undefined' ? FIRST : stored()
  } catch {
    return null
  }
}
let opened = initial()
/** 不能确认归属时不接触原始库。后台线程使用主页面传来的名字。 */
export const SPACE: string = opened === null ? 'blocked' : typeof localStorage === 'undefined' ? (/^s\d+$/.exec((globalThis as { name?: string }).name ?? '')?.[0] ?? '') : opened.now
export const nameHere = (name: string): string => (SPACE ? `${name}-${SPACE}` : name)
export function accountHere(): Who | null {
  const here = opened?.all.find((x) => x.key === SPACE)
  return here?.account ? { id: here.account, email: here.email ?? '' } : null
}
export const spaces = stored
const same = (a: Spaces | null, b: Spaces) => JSON.stringify(a) === JSON.stringify(b)
export function movedElsewhere(): boolean {
  try {
    return !same(opened, stored())
  } catch {
    return true
  }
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
      let current: Spaces
      try {
        current = stored()
      } catch (error) {
        if (!saved || change) throw error
        localStorage.setItem(KEY, JSON.stringify(saved))
        throw new Error('space.restored')
      }
      if (saved && !same(saved, current)) {
        if (change) throw new Error('space.changed')
        localStorage.setItem(KEY, JSON.stringify(saved))
        throw new Error('space.restored')
      }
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
