/**
 * pnpm cmaps：把 pdf.js 自带的日语编码表打成一个小包，给没有写明文字对应关系的日语 PDF 用。
 * 换 pdfjs-dist 的版本时重跑一次。包和装着的版本不一样时，单元测试会报错。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { packMaps } from '../packages/importer/src/testing/maps.ts'

const target = fileURLToPath(new URL('../packages/importer/src/pdf/cmaps.zip', import.meta.url))
const folder = new URL('../packages/importer/node_modules/pdfjs-dist/cmaps/', import.meta.url)
const bytes = packMaps(readdirSync(folder).map((name) => [name, readFileSync(new URL(name, folder))]))
writeFileSync(target, bytes)
console.log(`${target}：${Math.round(bytes.length / 1024)} KB`)
