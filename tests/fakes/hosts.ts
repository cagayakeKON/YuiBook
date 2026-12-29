import { fileURLToPath } from 'node:url'

/**
 * 换同步服务器的测试里有哪几个网址。只在测试的代理里才有，见 net.ts。
 * 用保留给示例的 example.com 和 example.org，不用 .test：Linux 的 WebKit（libsoup）不认识 .test 这种后缀，
 * 会把 sync.*.test 当成和 books.*.test 不同的网站，丢掉登录的 cookie（WebKit 337671）。真的域名没有这个问题。
 * 桌面版只用 Chromium，UPDATES 要和排练脚本一致，仍用 .test。
 */
const at = (host: string) => `https://${host}`
/** 打开应用的地方，也是默认的同步服务器 A */
export const BOOKS = at('books.example.com')
/** 另外部署的 B，和 A 在同一个域名下 */
export const SYNC = at('sync.example.com')
/** 是真的服务器，但没有写明信任 BOOKS */
export const STRICT = at('strict.example.com')
/** 是真的服务器，也信任 BOOKS，但在别的域名下 */
export const FAR = at('sync.example.org')
/** 只回答 200 和 {"ok":true} 的 */
export const PLAIN = at('plain.example.com')
/** 什么都跳去 EVIL 的 */
export const JUMPING = at('jumping.example.com')
/** 接了，一直不回答的 */
export const SILENT = at('silent.example.com')
/** 不该有任何请求的地方 */
export const EVIL = at('evil.example.org')
/** 放桌面版更新说明和安装包的地方。和 scripts/desktop-rehearse.mjs 里写的一样 */
export const UPDATES = at('updates.yui.test')

/** 测试单独打包，和正式应用支持相同的服务器地址 */
export const SERVERS_DIST = fileURLToPath(new URL('../dist/servers', import.meta.url))
