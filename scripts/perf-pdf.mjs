/**
 * node --expose-gc scripts/perf-pdf.mjs [页数…] [--kind ragged|aligned|cells|endless] [--from <importer 的文件夹>] [--read]
 * 量 PDF 排成书稿要多久、占多少内存。书是现做的：每页 32 行，右边不齐（ragged）、两边对齐（aligned）各一种，
 * 另有一个字一格的竖排（cells）和整本只有一段的坏例子（endless）。
 * “换选项”是连着换六次选项重排，和用户在预览里来回点一样。--from 用来和旧版本比，--read 另外量打开文件，带插图和扫描件的也量。
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const at = args.indexOf('--from')
const home = pathToFileURL(`${resolve(at < 0 ? 'packages/importer' : args[at + 1])}/`)
const sizes = args.filter((a) => /^\d+$/.test(a)).map(Number)
const only = args[args.indexOf('--kind') + 1]
const { arrange } = await import(new URL('src/pdf/arrange.ts', home))
const DEFAULTS = { direction: 'auto', margins: true, reflow: true }
const LINES = 32

/** 每次都一样的随机数 */
function dice(seed) {
  let n = seed
  return () => {
    n = (n * 1103515245 + 12345) & 0x7fffffff
    return n / 0x7fffffff
  }
}
const WORDS = 'the rain had not stopped since early morning and nobody in village could remember name of keeper who folded letter carefully before walking back to harbour where small boats were waiting for another quiet night'.split(' ')
/** 英语，每六行左右一段。ragged 时每一行到哪里都不一样 */
function english(pages, ragged) {
  const roll = dice(7)
  let left = 0
  return Array.from({ length: pages }, (_, n) => {
    const pieces = [{ text: 'THE KEEPER OF THE HARBOUR', x: 140, y: 30, w: 120, h: 7, size: 7, flow: 'across' }]
    for (let i = 0; i < LINES; i++) {
      const first = left === 0
      if (first) left = 4 + Math.floor(roll() * 6)
      left--
      const [from, width] = [first ? 64 : 50, left === 0 ? 60 + roll() * 180 : ragged ? 170 + roll() * 130 : 300]
      let text = ''
      while (text.length * 4.9 < width - (from - 50) - 20) text += `${text ? ' ' : ''}${WORDS[Math.floor(roll() * WORDS.length)]}`
      if (first) text = text.charAt(0).toUpperCase() + text.slice(1)
      if (left === 0) text += '.'
      pieces.push({ text, x: from, y: 56 + i * 14.5, w: width - (from - 50), h: 10, size: 10, flow: 'across' })
    }
    pieces.push({ text: String(n + 1), x: 200, y: 560, w: 10, h: 7, size: 7, flow: 'across' })
    return { width: 400, height: 595, pieces, tilted: [], unknown: 0, foreign: 0, letters: pieces.reduce((sum, p) => sum + p.text.replace(/\s/g, '').length, 0) }
  })
}
const STORY = '雨は朝から降り続いていた。駅までの道は思ったより長く、靴の底に水がしみてきた。店の主人は黙ってうなずき、奥の戸を開けた。'
/** 日语竖排，一个字是一截，最费内存。每八行一段，endless 时整本是一段 */
function japanese(pages, endless) {
  let i = 0
  return Array.from({ length: pages }, () => {
    const pieces = []
    for (let n = 0; n < 16; n++) {
      const indent = endless || n % 8 ? 0 : 1
      for (let c = indent; c < 38; c++) pieces.push({ text: STORY[i++ % STORY.length], x: 370 - n * 20, y: 60 + c * 12, w: 12, h: 12, size: 12, flow: 'across' })
    }
    return { width: 420, height: 595, pieces, tilted: [], unknown: 0, foreign: 0, letters: pieces.length }
  })
}
const KINDS = { ragged: (n) => english(n, true), aligned: (n) => english(n, false), cells: (n) => japanese(n, false), endless: (n) => japanese(n, true) }
const TURNS = [{ reflow: false }, {}, { margins: false }, { direction: 'vertical' }, { direction: 'horizontal' }, {}].map((o) => ({ ...DEFAULTS, ...o }))

const ms = (n) => `${Math.round(n)}`.padStart(7)
const mb = (n) => `${Math.round(n / 1e6)}`.padStart(6)
const heap = () => {
  globalThis.gc?.()
  return process.memoryUsage().heapUsed
}
const digest = (book) =>
  createHash('sha1')
    .update(JSON.stringify([book.chapters, book.tally]))
    .digest('hex')
    .slice(0, 8)
console.log('种类      页数  第一次   换六次（毫秒）  位置占用  排好后多占（MB）  结果')
for (const [name, make] of Object.entries(KINDS).filter(([k]) => !KINDS[only] || k === only))
  for (const n of sizes.length ? sizes : [100, 200, 400, 800]) {
    const empty = heap()
    const source = { pages: make(n), title: '', authors: [], language: null, bookmarks: [] }
    const loaded = heap()
    const time = (options) => {
      const from = performance.now()
      const made = arrange(source, options)
      return [performance.now() - from, made]
    }
    const [first, made] = time(DEFAULTS)
    const kept = heap() - loaded
    const turns = TURNS.reduce((sum, options) => sum + time(options)[0], 0)
    console.log(`${name.padEnd(8)} ${String(n).padStart(4)} ${ms(first)} ${ms(turns)}          ${mb(loaded - empty)}    ${mb(kept)}            ${digest(made.book)}`)
  }

if (args.includes('--read')) {
  const { readPdf } = await import(new URL('src/pdf/index.ts', home))
  const { justify, makePdf } = await import(new URL('src/testing/pdf.ts', home))
  const part = (name) => async () => new Uint8Array(readFileSync(new URL(`src/pdf/${name}.zip`, home)))
  const line = 'the rain had not stopped since the early morning and nobody'
  /** 每页都是字；每十页一张 1200×1700 的整页插图；每页都是识别过的扫描件 */
  const files = {
    只有字: () => [],
    带插图: (i) => (i % 10 === 5 ? [{ at: [0, 0, 420, 595], pixels: [1200, 1700] }] : []),
    扫描件: () => [{ at: [0, 0, 420, 595], pixels: [1200, 1700], over: true }],
  }
  for (const n of sizes.length ? sizes : [100, 400])
    for (const [name, pictures] of Object.entries(files).filter(([k]) => k !== '扫描件' || n <= 100)) {
      const bytes = makePdf({
        pages: Array.from({ length: n }, (_, i) => {
          const shown = pictures(i)
          const text = justify(
            Array.from({ length: LINES }, () => line),
            { y: 40, pitch: 15, indent: i % 2 ? 14 : 0 },
          )
          return { texts: name === '带插图' && shown.length ? [] : text, pictures: shown }
        }),
      })
      const size = bytes.length
      const empty = heap()
      let peak = 0
      const from = performance.now()
      const { source } = await readPdf(bytes, {
        maps: part('cmaps'),
        decoders: part('decoders'),
        progress: () => {
          const { heapUsed, arrayBuffers } = process.memoryUsage()
          peak = Math.max(peak, heapUsed + arrayBuffers)
        },
      })
      const took = performance.now() - from
      console.log(`打开 ${n} 页的文件（${name}，${mb(size).trim()} MB）：${Math.round(took)} 毫秒，途中最多占 ${mb(peak).trim()} MB，读完多占 ${mb(heap() - empty).trim()} MB，${source.pages.reduce((sum, page) => sum + (page.pictures?.length ?? 0), 0)} 张插图`)
    }
}
