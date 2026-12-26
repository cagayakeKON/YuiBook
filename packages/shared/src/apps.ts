import { z } from 'zod'

/** 连接外面的 AI（Claude、ChatGPT、Gemini）：授权画面、设置里“连接的应用”和服务器说话的格式 */

/** 用户能分别允许的几件事 */
export const appScopes = ['records:read', 'records:add', 'records:edit', 'text:read'] as const
export type AppScope = (typeof appScopes)[number]
/** 仅在应用申请了添加收藏时预选这一项。 */
export const usualScopes: readonly AppScope[] = ['records:add']

/** 授权画面的网址里带着的那一串，原样交回去，服务器看签名对不对 */
export const appAsk = z.object({ query: z.string().min(1).max(8000) })
export const appAsked = z.object({
  name: z.string(),
  /** 同意以后跳到哪个网站。null 是跳到这台设备自己身上的程序 */
  site: z.string().nullable(),
  /** 内容会发给哪家公司。认不出的是它的网站 */
  company: z.string().nullable(),
  scopes: z.array(z.enum(appScopes)),
  /** 登录着的是谁 */
  email: z.string(),
  /** 设置里的总开关开着没有 */
  open: z.boolean(),
  /** 授权页显示的账号、申请和已有连接快照。 */
  revision: z.string(),
  existing: z.array(z.object({ name: z.string(), scopes: z.array(z.enum(appScopes)) })),
  previous: z.array(z.enum(appScopes)),
  status: z.enum(['new', 'working', 'approved', 'denied']),
})
export type AppAsked = z.infer<typeof appAsked>
export const appAnswer = appAsk.extend({ allow: z.boolean(), scopes: z.array(z.enum(appScopes)), enable: z.boolean(), revision: z.string().min(1).max(128) })
export type AppAnswer = z.infer<typeof appAnswer>
/** 接着跳到哪里 */
export const appGoTo = z.object({ url: z.string() })

/** words 是存的全是单词，add 是里面还有句子或语法 */
export const appChangeKinds = ['words', 'add', 'note', 'tag'] as const
export const connectedApp = z.object({
  id: z.string(),
  name: z.string(),
  scopes: z.array(z.enum(appScopes)),
  usedAt: z.number().nullable(),
  /** 一共存了几条，撤销了的不算 */
  saved: z.number(),
  /** 存的全是单词 */
  onlyWords: z.boolean(),
  /** 手动登记的，还没有连上过 */
  waiting: z.boolean(),
})
export type ConnectedApp = z.infer<typeof connectedApp>
/** 外面的 AI 改过的一次，能一起撤销 */
export const appChange = z.object({ app: z.string().optional(), id: z.string(), by: z.string(), kind: z.enum(appChangeKinds), count: z.number(), at: z.number(), items: z.array(z.string().nullable()) })
export type AppChange = z.infer<typeof appChange>
export const appsView = z.object({
  open: z.boolean(),
  /** 要填进 Claude、ChatGPT、Gemini 的地址 */
  address: z.string(),
  apps: z.array(connectedApp),
  changes: z.array(appChange),
  hasOlder: z.boolean().optional(),
})
export type AppsView = z.infer<typeof appsView>
export const appsOpen = z.object({ open: z.boolean() })

const LOCAL = ['localhost', '127.0.0.1', '[::1]']
/** 跳到用户自己电脑上的程序，例如 Claude Code */
export const isLocalAddress = (address: string): boolean => URL.canParse(address) && LOCAL.includes(new URL(address).hostname)
/** 手动登记：有的应用要用户填编号和密码。密码只在做好时给一次 */
export const appManual = z.object({
  name: z.string().trim().min(1).max(40),
  redirect: z
    .url({ protocol: /^https?$/ })
    .max(500)
    // 没有加密的只能是自己电脑上的
    .refine((address) => !address.includes('#') && (address.startsWith('https:') || isLocalAddress(address))),
})
export const appKeys = z.object({ id: z.string(), secret: z.string() })
export type AppKeys = z.infer<typeof appKeys>
/** 撤销以后，有几条因为后来又改过，没有动 */
export const appUndone = z.object({ kept: z.number() })
