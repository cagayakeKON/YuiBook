/**
 * pnpm book "<书的路径>"：在本机读一本真的书，只打印数字和标题，用来核对。
 * 书和它的文字不放进仓库。PDF 可以再加选项：--horizontal、--vertical、--keep-margins、--keep-lines。
 */
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { formatOf, ImportProblem, PDF_DEFAULTS, readBook } from '../packages/importer/src/index.ts'

const [path, ...flags] = process.argv.slice(2)
if (!path) {
  console.error('用法：pnpm book "<EPUB、TXT 或 PDF 的路径>"')
  process.exit(1)
}
const from = performance.now()
async function readPages(bytes) {
  const { arrange, readPdf } = await import('../packages/importer/src/pdf/index.ts')
  const part = (name) => async () => new Uint8Array(readFileSync(new URL(`../packages/importer/src/pdf/${name}.zip`, import.meta.url)))
  const { source } = await readPdf(bytes, { maps: part('cmaps'), decoders: part('decoders') })
  const direction = ['horizontal', 'vertical'].find((d) => flags.includes(`--${d}`)) ?? PDF_DEFAULTS.direction
  const { book, report } = arrange(source, { direction, margins: !flags.includes('--keep-margins'), reflow: !flags.includes('--keep-lines') })
  console.log(`${report.pages} 页，${report.direction === 'vertical' ? '竖排' : '横排'}，去掉 ${report.removed} 处页眉页脚`)
  const pictures = source.pages.flatMap((p, n) => (p.pictures ?? []).map((it) => `${n + 1} 页 ${it.width}×${it.height}${it.whole ? ' 整页' : ''}${it.labels ? ' 带小字' : ''}${it.file ? '' : ' 解不开'}`))
  if (pictures.length) console.log(`插图 ${pictures.length} 张：${pictures.join('；')}`)
  for (const [name, pages] of Object.entries({ 没有字的页: report.blank, 只有图的页: report.pictured, 像乱码的页: report.garbled, 打不开的页: report.failed })) if (pages.length) console.log(`${name}：${pages.join('、')}`)
  return book
}
try {
  const bytes = new Uint8Array(readFileSync(path))
  const book = formatOf(bytes) === 'pdf' ? await readPages(bytes) : readBook(bytes)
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
