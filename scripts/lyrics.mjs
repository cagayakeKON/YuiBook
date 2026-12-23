/**
 * pnpm lyrics "<书>" "<LRC>" [录音有几秒]：在本机拿一份真的歌词和一本真的书对一遍，只打印数字，用来核对。
 * 书、歌词和它们的文字不放进仓库。
 */
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { checkLyrics } from '../apps/web/src/engine/align/lyrics.ts'
import { draftChapters } from '../apps/web/src/engine/text/split.ts'
import { readBook } from '../packages/importer/src/index.ts'
import { language } from '../packages/languages/src/index.ts'

const [path, lyrics, duration] = process.argv.slice(2)
if (!path || !lyrics) {
  console.error('用法：pnpm lyrics "<EPUB 或 TXT 的路径>" "<LRC 的路径>" [录音有几秒]')
  process.exit(1)
}
const book = readBook(new Uint8Array(readFileSync(path)))
const chapters = draftChapters(book.chapters, language(process.env.BOOK_LANGUAGE ?? 'ja'))
const packs = chapters.map((c) => ({ version: 1, chapter: c.id, title: c.title, kind: c.kind, sentences: c.sentences.map((s) => ({ ...s, words: [] })), blocks: c.blocks }))
const from = performance.now()
const { ok, problem } = await checkLyrics(new Uint8Array(readFileSync(lyrics)), packs, duration ? Number(duration) : null)
const took = Math.round(performance.now() - from)
if (problem) {
  const lines = problem.code === 'lines' ? problem.lines : []
  console.log(`不能用：${problem.code}，${lines.length} 行，用 ${took} 毫秒`)
  for (const why of new Set(lines.map((l) => l.why)))
    console.log(
      `${why}：第 ${lines
        .filter((l) => l.why === why)
        .slice(0, 40)
        .map((l) => l.n)
        .join('、')} 行`,
    )
  process.exitCode = 1
} else {
  console.log(`能用。${ok.lines} 行，放不准 ${ok.unsure} 行，插图里的字 ${ok.pictures.places} 处 ${ok.pictures.lines} 行，用 ${took} 毫秒`)
  for (const c of packs) console.log(`${c.chapter} ${c.kind.padEnd(5)} ${c.sentences.length} 句，有时间 ${c.sentences.filter((s) => s.id in ok.starts).length}，知道结束 ${c.sentences.filter((s) => s.id in ok.ends).length}`)
}
