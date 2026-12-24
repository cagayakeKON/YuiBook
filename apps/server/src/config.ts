import { z } from 'zod'

const env = z.object({
  /** 应用的网址，例如 https://yuibook.example.com。链接用它拼，别的网站发来的请求按它拒绝 */
  YUIBOOK_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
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
}

/** 缺一个或者不对，就说清楚是哪个，不启动。只说名字，不把填的内容打印出来 */
export function readConfig(from: Record<string, string | undefined>): Config {
  const read = env.safeParse(from)
  if (!read.success) throw new Error(`环境变量配置有误或缺失：${[...new Set(read.error.issues.map((i) => i.path.join('.')))].join('、')}。请参考 .env.example`)
  const { YUIBOOK_URL: url, YUIBOOK_SECRET: secret, YUIBOOK_DATA: data, YUIBOOK_PORT: port, YUIBOOK_BEHIND_PROXY: proxy, YUIBOOK_SPACE_GB: gigabytes, YUIBOOK_APP_SITES: appSites } = read.data
  return { url, secret, data, port, behindProxy: proxy === '1', space: Math.round(gigabytes * 1024 ** 3), appSites }
}
