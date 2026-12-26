import { createHash } from 'node:crypto'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp } from '@better-auth/mcp'
import { appScopes, deviceKinds, HEADERS, PASSWORD_MIN } from '@yuibook/shared'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { jwt } from 'better-auth/plugins'
import type { Config } from '../config.ts'
import type { Db } from '../db/index.ts'

/** 只由我们自己写，外面发来的会先去掉 */
export const IP_HEADER = 'x-yuibook-ip'
const DAY = 24 * 3600
/** 外面的 AI 用的地址。令牌只能用在这里 */
export const mcpAddress = (url: string): string => `${url}/mcp`
/**
 * Cookie 只分主机，不分端口：同一台机器上开两个服务，名字一样就会互相盖掉。
 * 网址里写明了端口的，名字也带上端口。一般的 https 网址还叫原来的，登录过的不受影响。
 */
export const cookiePrefix = (url: string): string => {
  const { port } = new URL(url)
  return port ? `yuibook-${port}` : 'yuibook'
}
/** 改名以前登录的还认：没有新名字的，把旧名字的当作自己的。别的服务签的过不了签名检查 */
export function ownCookies(cookies: string, prefix: string): string {
  if (prefix === 'yuibook' || cookies.includes(`${prefix}.session_token=`)) return cookies
  return cookies.replace(/(^|;\s*)(__Secure-)?yuibook\.session_token=/, `$1$2${prefix}.session_token=`)
}
/** 登录和授权在这一页，不打开本机的书 */
export const ACCOUNT_PAGE = '/account.html'
/** 令牌在数据库里只存指纹 */
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('base64url')

const kindOf = (text: string | null | undefined) => deviceKinds.find((k) => k === text) ?? 'other'

/** 去应用的网址看它是谁。用插件自带的，它会挡住内网的地址；只有测试换成假的 */
export type FetchApp = typeof fetchClientMetadataResource

/** 账号、登录和授权都用 Better Auth。注册关着，只能经过我们自己的链接，见 accounts.ts */
export async function createAuth(db: Db, config: Pick<Config, 'url' | 'secret' | 'trustedOrigins'>, fetchApp: FetchApp = fetchClientMetadataResource) {
  const auth = betterAuth({
    appName: 'YuiBook',
    baseURL: config.url,
    basePath: '/api/auth',
    secret: config.secret,
    database: db,
    trustedOrigins: [config.url, ...config.trustedOrigins],
    telemetry: { enabled: false },
    logger: { level: 'error', log: () => console.error('auth', 'request failed') },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: PASSWORD_MIN, maxPasswordLength: 128 },
    user: { additionalFields: { admin: { type: 'boolean', defaultValue: false, input: false } } },
    session: {
      // 登录一次管 90 天，在用就自动延长
      expiresIn: 90 * DAY,
      updateAge: DAY,
      additionalFields: { device: { type: 'string', defaultValue: 'other', input: false }, seenAt: { type: 'number', bigint: true, defaultValue: 0, input: false } },
    },
    databaseHooks: {
      // 从哪里连来的、用什么浏览器，用不着，不记
      session: { create: { before: async (session, ctx) => ({ data: { ...session, ipAddress: null, userAgent: null, device: kindOf(ctx?.headers?.get(HEADERS.device)), seenAt: Date.now() } }) } },
    },
    rateLimit: { enabled: true, storage: 'memory' },
    // 授权时出了错，也回到我们自己的那一页说明
    onAPIError: { errorURL: `${config.url}${ACCOUNT_PAGE}` },
    plugins: [
      // 发令牌的写成域名的最上层：Gemini 只去那里找说明
      jwt({ disableSettingJwtHeader: true, jwt: { issuer: config.url } }),
      mcp({
        resource: mcpAddress(config.url),
        loginPage: ACCOUNT_PAGE,
        consentPage: ACCOUNT_PAGE,
        scopes: [...appScopes, 'offline_access'],
        grantTypes: ['authorization_code', 'refresh_token'],
        // 90 天没有用过才要重新连，和登录一样。在用就一直延长
        refreshTokenExpiresIn: 90 * DAY,
        refreshTokenReuseInterval: 30,
        storeTokens: { hash: async (token) => tokenHash(token) },
        // 谁都能来登记，所以在 apps/routes.ts 里先挡一道
        // 仅服务端内部用其验证授权页签名，不在路由开放 public-client-prelogin。
        allowPublicClientPrelogin: true,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: 'infer',
        // 三家的服务器都从几个地址来，按地址限会互相挡住
        rateLimit: { token: { window: 60, max: 120 }, register: { window: 60, max: 30 } },
      }),
      cimd({ fetchClientMetadataResource: fetchApp, metadataProfile: 'mcp-2026-07-28' }),
    ],
    advanced: { cookiePrefix: cookiePrefix(config.url), ipAddress: { ipAddressHeaders: [IP_HEADER] } },
  })
  await (await getMigrations(auth.options)).runMigrations()
  // 邀请、重设密码命令执行后就会关闭数据库，先等 OAuth 插件完成初始化。
  await auth.$context
  return auth
}
export type Auth = Awaited<ReturnType<typeof createAuth>>
