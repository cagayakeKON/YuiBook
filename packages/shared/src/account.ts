import { z } from 'zod'

/** 应用和服务器说账号的事用的格式，两边用同一份 */

export const PASSWORD_MIN = 10
export const password = z.string().min(PASSWORD_MIN).max(128)
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254))

export const deviceKinds = ['ipad', 'iphone', 'android', 'windows', 'mac', 'linux', 'other'] as const
export type DeviceKind = (typeof deviceKinds)[number]

/** 每次请求都带着：登录时记下是什么设备；这一页以为自己是哪个账号，对不上就不给，免得两个账号的东西混在一起 */
export const HEADERS = { device: 'x-yuibook-device', account: 'x-yuibook-account' } as const

/** 服务器说不行的原因 */
export const problems = [
  /** 没有登录，或者登录已经失效 */
  'signedOut',
  /** 登录着的是另一个账号 */
  'otherAccount',
  /** 邮箱或密码不对 */
  'wrong',
  /** 试得太快 */
  'tooFast',
  /** 链接用过了、过期了或者不对 */
  'link',
  /** 这个邮箱已经有账号 */
  'taken',
  /** 服务器从备份恢复过，要从头比一遍 */
  'restart',
  /** 云端的空间满了 */
  'full',
  /** 只有管理员能做 */
  'notAdmin',
  'notFound',
  'badRequest',
  /** 服务器自己出错 */
  'broken',
] as const
export type Problem = (typeof problems)[number]
export const problemReply = z.object({ problem: z.enum(problems), rejected: z.object({ collection: z.string(), id: z.string() }).optional() })

export const signedIn = z.object({ id: z.string(), email: z.string() })
export const device = z.object({ id: z.string(), kind: z.enum(deviceKinds).catch('other'), seenAt: z.number(), current: z.boolean() })
export const account = signedIn.extend({ admin: z.boolean(), devices: z.array(device) })
export type Account = z.infer<typeof account>
export type Device = z.infer<typeof device>

/** 邀请和重设密码都是一次性的链接。重设的写明是哪个账号 */
export const linkInfo = z.discriminatedUnion('kind', [z.object({ kind: z.literal('invite') }), z.object({ kind: z.literal('reset'), email: z.string() })])
export type LinkInfo = z.infer<typeof linkInfo>
export const linkCode = z.object({ code: z.string().min(1).max(200) })
export const linkUse = linkCode.extend({ email: email.optional(), password })

/** 管理员看到的 */
export const newLink = z.object({ id: z.string(), url: z.string(), expiresAt: z.number() })
export type NewLink = z.infer<typeof newLink>
export const people = z.object({
  people: z.array(z.object({ id: z.string(), email: z.string(), admin: z.boolean(), createdAt: z.number() })),
  invites: z.array(z.object({ id: z.string(), createdAt: z.number(), expiresAt: z.number() })),
})
export type People = z.infer<typeof people>
