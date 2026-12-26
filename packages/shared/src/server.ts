import { z } from 'zod'

/**
 * 同步服务器的地址。应用和同步服务都用这一份规则：
 * 只收 https://域名[:端口]。http 只给本机开发和测试，由调用的一方说明现在是不是在本机。
 */

/** 本机。浏览器也把这几个当作安全的地址 */
export const isLoopback = (hostname: string): boolean => hostname === 'localhost' || hostname.endsWith('.localhost') || /^127(?:\.\d{1,3}){3}$/.test(hostname) || hostname === '[::1]'

/** 填的地址哪里不对。empty 没有填；scheme 不是 https:// 开头；more 后面多了路径、参数或登录名；host 域名不对 */
export type AddressTrouble = 'empty' | 'scheme' | 'more' | 'host'
export type Address = { origin: string; trouble?: undefined } | { origin?: undefined; trouble: AddressTrouble }

const HOST = /^(?:\[[\da-f:.]+\]|[a-z\d_](?:[a-z\d_-]*[a-z\d_])?(?:\.[a-z\d_](?:[a-z\d_-]*[a-z\d_])?)*)$/

/** 读填的地址。前后的空格、末尾的一条斜线、写明的 443 都去掉，得到唯一的写法 */
export function readAddress(text: string, local = false): Address {
  const typed = text.trim()
  if (!typed) return { trouble: 'empty' }
  const [, scheme, rest] = /^([a-z][a-z\d+.-]*):\/\/(.*)$/is.exec(typed) ?? []
  if (!scheme || rest === undefined || !/^https?$/i.test(scheme)) return { trouble: 'scheme' }
  // 先看原来的写法：URL 会把 ..、空的 ? 和反斜线悄悄改掉
  if (/[/?#@\\\s]/.test(rest.replace(/\/$/, ''))) return { trouble: 'more' }
  let url: URL
  try {
    url = new URL(typed)
  } catch {
    return { trouble: 'host' }
  }
  // 通配符也能通过 URL 的检查，这里要写明是哪一个
  if (url.hostname.length > 253 || !HOST.test(url.hostname)) return { trouble: 'host' }
  if (url.protocol !== 'https:' && !(local && isLoopback(url.hostname))) return { trouble: 'scheme' }
  return { origin: url.origin }
}

/** 环境变量里的几个地址，用逗号或空格隔开。有一个不对就整个不收 */
export function readAddresses(text: string, local: boolean): string[] | null {
  const read = text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((one) => readAddress(one, local).origin)
  return read.every((origin) => origin !== undefined) ? [...new Set(read)] : null
}

/** 应用和服务器说话的方式。改了、旧的应用不能再用时才加一 */
export const SYNC_PROTOCOL = 1
/** 不用登录就能问的：这是不是 YuiBook，合不合用 */
export const SERVER_PATH = '/api/server'
export const serverInfo = z.object({
  app: z.literal('yuibook'),
  protocols: z.array(z.number().int().positive()).max(100),
  /** 服务器自己认的地址 */
  url: z.string().max(300),
  /** 问的这个网站，服务器收不收 */
  trusted: z.boolean(),
  /** 受信任的跨站登录能在浏览器拒收 Cookie 时使用备用会话 */
  sessionHeader: z.literal(true).optional(),
  /** 浏览器报告的站点关系。旧浏览器可能不提供，客户端以实际登录状态为准 */
  site: z.enum(['same-origin', 'same-site', 'cross-site', 'none']).nullable(),
})
export type ServerInfo = z.infer<typeof serverInfo>
