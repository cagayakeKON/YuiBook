import { isLoopback, readAddress, readAddresses } from '@yuibook/shared'
import { z } from 'zod'

const env = z.object({
  /** 应用的网址，例如 https://yuibook.example.com。链接用它拼，别的网站发来的请求按它拒绝 */
  YUIBOOK_URL: z.string().transform((url, ctx) => {
    const parsed = readAddress(url, true)
    if (parsed.origin) return parsed.origin
    ctx.addIssue({ code: 'custom', message: '服务地址必须为不带路径的 HTTPS 网址或本机地址（如 https://example.com）' })
    return z.NEVER
  }),
  /** 给登录签名用的，至少 32 个字符。换掉以后，所有设备都要重新登录 */
  YUIBOOK_SECRET: z.string().min(32),
  /** 数据库和文件放在哪个文件夹 */
  YUIBOOK_DATA: z.string().min(1),
  YUIBOOK_PORT: z.coerce.number().int().min(1).max(65535).default(5182),
  /** 前面有 Caddy 时写 1。这时才相信它说的“是谁连过来的” */
  YUIBOOK_BEHIND_PROXY: z.enum(['0', '1']).default('0'),
  /** 每个账号最多放多少 GB 的文件 */
  YUIBOOK_SPACE_GB: z.coerce.number().positive().default(20),
  /** 除了 Claude、ChatGPT、Gemini，还有哪些网站的应用能自己来登记。用逗号隔开，例如 app.example.com */
  YUIBOOK_APP_SITES: z
    .string()
    .default('')
    .transform((text) =>
      text
        .split(',')
        .map((site) => site.trim().toLowerCase())
        .filter(Boolean),
    ),
  /** 还有哪些网址上的 YuiBook 可以连到这里，例如 https://books.example.com。要一个个写全，不能用通配符 */
  YUIBOOK_TRUSTED_ORIGINS: z.string().default(''),
})

export interface Config {
  url: string
  secret: string
  data: string
  port: number
  behindProxy: boolean
  /** 每个账号最多多少字节 */
  space: number
  appSites: string[]
  /** 自己以外，还收哪些网站上的 YuiBook 发来的 */
  trustedOrigins: string[]
}

/** 缺一个或者不对，就说清楚是哪个，不启动。只说名字，不把填的内容打印出来 */
export function readConfig(from: Record<string, string | undefined>): Config {
  const read = env.safeParse(from)
  const wrong = (names: string[]) => new Error(`环境变量配置有误或缺失：${[...new Set(names)].join('、')}。请参考 .env.example`)
  if (!read.success) throw wrong(read.error.issues.map((i) => i.path.join('.')))
  const { YUIBOOK_URL: url, YUIBOOK_SECRET: secret, YUIBOOK_DATA: data, YUIBOOK_PORT: port, YUIBOOK_BEHIND_PROXY: proxy, YUIBOOK_SPACE_GB: gigabytes, YUIBOOK_APP_SITES: appSites } = read.data
  // 自己在本机时，才收别的本机网址
  const trusted = readAddresses(read.data.YUIBOOK_TRUSTED_ORIGINS, isLoopback(new URL(url).hostname))
  if (!trusted) throw wrong(['YUIBOOK_TRUSTED_ORIGINS'])
  return { url, secret, data, port, behindProxy: proxy === '1', space: Math.round(gigabytes * 1024 ** 3), appSites, trustedOrigins: trusted.filter((origin) => origin !== url) }
}
