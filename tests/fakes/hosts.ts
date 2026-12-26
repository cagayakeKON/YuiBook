import { fileURLToPath } from 'node:url'

/** 换同步服务器的测试里有哪几个网址。只在测试的代理里才有，见 net.ts */
const at = (host: string) => `https://${host}`
/** 打开应用的地方，也是默认的同步服务器 A */
export const BOOKS = at('books.yui.test')
/** 另外部署的 B，和 A 在同一个域名下 */
export const SYNC = at('sync.yui.test')
/** 是真的服务器，但没有写明信任 BOOKS */
export const STRICT = at('strict.yui.test')
/** 是真的服务器，也信任 BOOKS，但在别的域名下 */
export const FAR = at('sync.other.test')
/** 只回答 200 和 {"ok":true} 的 */
export const PLAIN = at('plain.yui.test')
/** 什么都跳去 EVIL 的 */
export const JUMPING = at('jumping.yui.test')
/** 接了，一直不回答的 */
export const SILENT = at('silent.yui.test')
/** 不该有任何请求的地方 */
export const EVIL = at('evil.other.test')
/** 打包时没有写明的 */
export const UNLISTED = at('unlisted.yui.test')

/** 打包时写明能连的。EVIL 不在里面，跳过去也不行 */
export const LISTED = [SYNC, STRICT, FAR, PLAIN, JUMPING, SILENT]
/** 写明了 LISTED 的那一份应用 */
export const SERVERS_DIST = fileURLToPath(new URL('../dist/servers', import.meta.url))
