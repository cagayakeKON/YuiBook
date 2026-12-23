/**
 * 取日语词典（IPADIC，lindera 做好的），放到 apps/web/public/dict。
 * 只在没有时下载一次，版本要和 lindera-wasm 一样，内容要和写在这里的指纹一样。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '7.4.2'
const SHA256 = '351e03fb1b03381e61c44166dfb1b6b496c016a69d8c261b2cfe19d3a30b6446'
const SOURCE = `https://github.com/lindera/lindera/releases/download/v${VERSION}/lindera-ipadic-${VERSION}.zip`
const target = fileURLToPath(new URL(`../apps/web/public/dict/ipadic-${VERSION}.zip`, import.meta.url))
const matches = (bytes) => createHash('sha256').update(bytes).digest('hex') === SHA256

if (!existsSync(target) || !matches(readFileSync(target))) {
  console.log('下载日语词典，约 10.5 MB…')
  const reply = await fetch(SOURCE)
  if (!reply.ok) throw new Error(`下载不了词典：${reply.status}`)
  const bytes = new Uint8Array(await reply.arrayBuffer())
  if (!matches(bytes)) throw new Error('下载的词典和预期的不一样，没有保存')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, bytes)
}
