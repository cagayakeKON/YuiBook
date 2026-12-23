/**
 * pnpm align "<书>" "<识别结果>" <录音有几秒> [LRC]：拿存下来的识别结果和一本真的书比一遍，只打印数字。不联网，不花钱。
 * 改了 align/ 里的门槛或 listen/ 里的读法以后要跑。书、识别结果和它们的文字不放进仓库。
 * 识别结果是 haruka_dic 存的 full-transcript.json：每段 5 分钟，每个词有 text、start_us、end_us、chunk_id。
 */
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { piecesOf } from '../apps/web/src/engine/align/aligning.ts'
import { createEar } from '../apps/web/src/engine/align/ear.ts'
import { checkLyrics } from '../apps/web/src/engine/align/lyrics.ts'
import { createDesk } from '../apps/web/src/engine/text/desk.ts'
import { testDictionary } from '../packages/languages/src/analyze/testing.ts'

const [path, transcript, seconds, lyrics] = process.argv.slice(2)
const duration = Number(seconds)
if (!path || !transcript || !duration) {
  console.error('用法：pnpm align "<EPUB 或 TXT 的路径>" "<full-transcript.json 的路径>" <录音有几秒> [LRC 的路径]')
  process.exit(1)
}
const lang = process.env.BOOK_LANGUAGE ?? 'ja'
const desk = createDesk(async () => testDictionary())
await desk.open(new Uint8Array(readFileSync(path)))
const packs = []
for (const i of (await desk.plan(lang)).keys()) packs.push((await desk.chapter(i)).text)

const byPiece = new Map()
for (const w of JSON.parse(readFileSync(transcript, 'utf8')).raw_words) byPiece.set(w.chunk_id, [...(byPiece.get(w.chunk_id) ?? []), [w.text, w.start_us / 1e6, w.end_us / 1e6]])
const heard = [...byPiece.values()]
const pieces = piecesOf(duration)
if (pieces.length !== heard.length) console.log(`段数不一样：按时长是 ${pieces.length} 段，识别结果有 ${heard.length} 段`)

/** 去掉这些时间里的词，再从头对一遍 */
async function align(gone = []) {
  const ear = createEar(
    async () => packs,
    async () => testDictionary(),
  )
  await ear.open({ id: 'x', sample: false, chapters: [] }, lang, pieces.length)
  for (const [i, p] of pieces.entries()) await ear.hear(i, { version: 1, ...p, model: '', words: (heard[i] ?? []).filter(([, at]) => !gone.some(([a, b]) => at >= a && at < b)), pauses: [] })
  await ear.place(0)
  const chapters = []
  for (const i of packs.keys()) chapters.push(await ear.chapter(i))
  return { chapters, starts: new Map(chapters.flatMap((c) => Object.entries(c.starts))) }
}

const from = performance.now()
const whole = await align()
console.log(`从头比一遍 ${Math.round(performance.now() - from)} 毫秒`)
for (const [i, c] of whole.chapters.entries()) console.log(`${packs[i].chapter} ${packs[i].kind.padEnd(5)} ${packs[i].sentences.length} 句，本机定下 ${Object.keys(c.starts).length}，要问 ${c.asks.length}`)

// 去掉几处声音，每处连着 1、3、10、40 句：没有读的句子不能硬配上，别的句子不能跟着动
const timed = [...whole.starts]
const gone = []
const missing = new Set()
for (let k = 20, n = 0; k < timed.length - 60; k += 97, n++) {
  const part = timed.slice(k, k + [1, 3, 10, 40][n % 4])
  gone.push([part[0][1], timed[k + part.length][1]])
  for (const [id] of part) missing.add(id)
}
const { starts } = await align(gone)
const moved = timed.filter(([id, at]) => !missing.has(id) && starts.has(id) && Math.abs(starts.get(id) - at) > 1)
console.log(`去掉 ${gone.length} 处共 ${missing.size} 句的声音：硬配上 ${[...missing].filter((id) => starts.has(id)).length} 句，别的句子挪动 1 秒以上 ${moved.length} 句`)

if (lyrics) {
  const { ok, problem } = await checkLyrics(new Uint8Array(readFileSync(lyrics)), packs, duration)
  if (!ok) console.log(`歌词不能用：${problem.code}`)
  else {
    const apart = Object.entries(ok.starts)
      .filter(([id]) => whole.starts.has(id))
      .map(([id, at]) => Math.abs(at - whole.starts.get(id)))
      .sort((a, b) => a - b)
    console.log(`和歌词都有时间的 ${apart.length} 句，差的中位数 ${apart[apart.length >> 1]?.toFixed(2)} 秒，${[1, 2, 5].map((s) => `超过 ${s} 秒 ${apart.filter((x) => x > s).length}`).join('，')}`)
  }
}
