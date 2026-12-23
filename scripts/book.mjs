/**
 * pnpm book "<书的路径>"：在本机读一本真的书，只打印数字和标题，用来核对。
 * 书和它的文字不放进仓库。
 */
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { ImportProblem, readBook } from '../packages/importer/src/index.ts'

const path = process.argv[2]
if (!path) {
  console.error('用法：pnpm book "<EPUB 或 TXT 的路径>"')
  process.exit(1)
}
const from = performance.now()
try {
  const book = readBook(new Uint8Array(readFileSync(path)))
  const count = (blocks, type) => blocks.filter((b) => b.type === type).length
  console.log(`${book.title} / ${book.authors.join('、')} / ${book.language ?? '没写语言'} / 封面 ${book.cover ?? '没有'}`)
  console.log(`用 ${Math.round(performance.now() - from)} 毫秒，章节来自 ${book.outline}`)
  for (const c of book.chapters) {
    const texts = c.blocks.filter((b) => b.type === 'text')
    console.log(`${c.kind.padEnd(5)} ${c.title || '（没有标题）'}  ${texts.reduce((n, b) => n + b.text.length, 0)} 字，${texts.length} 段，${count(c.blocks, 'image')} 图，${count(c.blocks, 'break')} 分隔，标题 ${texts.filter((b) => b.style === 'heading').length}`)
  }
  for (const [name, t] of Object.entries(book.tally)) console.log(`${name}：原文件 ${t.source}，读出 ${t.read}${t.source === t.read ? '' : '  ← 对不上'}`)
} catch (e) {
  if (!(e instanceof ImportProblem)) throw e
  console.log(`不能导入：${e.message}`)
  process.exitCode = 1
}
