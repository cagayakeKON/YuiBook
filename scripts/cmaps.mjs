/**
 * pnpm cmaps：把 pdf.js 自带的两样东西各打成一个小包，读 PDF 时用到才取。
 * cmaps.zip 是日语编码表，给没有写明文字对应关系的 PDF 用。decoders.zip 是 JPEG 2000、JBIG2 和传真格式的图片解码器。
 * 换 pdfjs-dist 的版本时重跑一次。包和装着的版本不一样时，单元测试会报错。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { packDecoders, packMaps } from '../packages/importer/src/testing/maps.ts'

for (const [name, from, pack] of [
  ['cmaps.zip', 'cmaps', packMaps],
  ['decoders.zip', 'wasm', packDecoders],
]) {
  const target = fileURLToPath(new URL(`../packages/importer/src/pdf/${name}`, import.meta.url))
  const folder = new URL(`../packages/importer/node_modules/pdfjs-dist/${from}/`, import.meta.url)
  const bytes = pack(readdirSync(folder).map((file) => [file, readFileSync(new URL(file, folder))]))
  writeFileSync(target, bytes)
  console.log(`${target}：${Math.round(bytes.length / 1024)} KB`)
}
