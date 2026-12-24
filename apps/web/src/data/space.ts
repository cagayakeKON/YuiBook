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
  try {
    const s = JSON.parse(text ?? '') as Spaces
    const right = Array.isArray(s.all) && Number.isInteger(s.next) && s.all.every((x) => /^(s\d+)?$/.test(x.key)) && s.all.some((x) => x.key === s.now)
    return right ? s : FIRST
  } catch {
    return FIRST
  }
}

const KEY = 'yuibook.spaces'
const stored = (): Spaces => {
  try {
    return readSpaces(localStorage.getItem(KEY))
  } catch {
    return FIRST
  }
}
/**
 * 这一页打开时用的是哪一套。换账号要重新载入页面，所以中途不会变。
 * 后台线程读不到 localStorage，由开它的那一页写在线程的名字里。
 */
export const SPACE: string = typeof localStorage === 'undefined' ? (/^s\d+$/.exec((globalThis as { name?: string }).name ?? '')?.[0] ?? '') : stored().now
export const nameHere = (name: string): string => (SPACE ? `${name}-${SPACE}` : name)

export function accountHere(): Who | null {
  const here = stored().all.find((x) => x.key === SPACE)
  return here?.account ? { id: here.account, email: here.email ?? '' } : null
}
export const spaces = stored
/** 另一个标签页换了账号，这一页还停在原来那一套 */
export const movedElsewhere = (): boolean => stored().now !== SPACE
/** 改好以后，调用的人要重新载入页面 */
export const changeSpace = (change: (s: Spaces) => Spaces): void => localStorage.setItem(KEY, JSON.stringify(change(stored())))
