/**
 * 阅读器性能基线与对照采集工具（离线、串行、无外部请求、无付费调用）。
 *
 * 用法示例：
 *   node scripts/perf.mjs --dist apps/web/dist --device ipad-landscape --book paired-long --trials 30
 *   node scripts/perf.mjs --baseline <基线dist> --dist apps/web/dist --device ipad-landscape --book paired-long --trials 30
 *   node scripts/perf.mjs --dist apps/web/dist --device desktop --book paired-long --scenarios diagnose
 *   node scripts/perf.mjs --baseline <基线dist> --dist apps/web/dist --device desktop-wide --mode scroll --book private-ja-novel --trials 3 --only "scroll-boundary,direct-explain"
 *     桌面的两组再加 --trace，每个版本最后另录一遍轨迹，只报画了几帧、丢了几帧和时间花在哪里。--trials 0 就只录轨迹
 *   node scripts/perf.mjs --builds "A=<dist>,B=<dist>@novt,C=<dist>@norise" --device ipad-landscape --book paired-long --trials 3 --only exit-back
 *
 * 每个版本写成 名字=打包目录，后面可以加：@novt 去掉浏览器自带的过场，@norise 去掉书脊和摊开的书进场的动画，@novt-norise 两样都去掉。
 * 同一份打包只差这一样，用来分清时间是谁花的，不是产品的开关。
 * 计时从输入事件算起，分开记：首个反馈、正确的正文、能点到正文、过场结束、后台补排结束；
 * 停顿分成过场里的和过场以后的两段。探针在输入之前就装好，不会漏掉最早的几帧。
 *
 * 注意：--private-epub 仅用于本机隔离测试，报告中只记录脱敏代号（private-ja-novel）与结构计数，不记录路径、书名或正文。
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { cpus, platform, release, tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ids } from '../apps/web/src/testids.ts'
import { denseBook, pairedBooks } from '../tests/files/rain.ts'
import { bringTo, DESKTOP, DESKTOP_FIELDS, desktopTable, pickTargets, runDesktopTrial } from './perf-desktop.mjs'
import { PROBE_IDS, PROBE_SCRIPT } from './perf-probe.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const requireFromTests = createRequire(new URL('../tests/package.json', import.meta.url))
const { chromium, webkit, devices } = requireFromTests('@playwright/test')

function rmSafe(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
  } catch {
    // Windows 下浏览器进程释放临时目录句柄可能略晚于 ctx.close，忽略残余清理锁以免中断长跑测试
  }
}

/** 这台电脑最近一小会儿有多忙，0 到 1 */
async function loadOf(ms = 350) {
  const sum = () => cpus().reduce((n, c) => ({ idle: n.idle + c.times.idle, all: n.all + Object.values(c.times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 })
  const a = sum()
  await new Promise((r) => setTimeout(r, ms))
  const b = sum()
  return Number((1 - (b.idle - a.idle) / Math.max(1, b.all - a.all)).toFixed(3))
}
/** 等别的程序静下来再量，最多等 waitMs。等不到就照跑，每一行都记下当时有多忙 */
const quiet = { max: 0.25, waitMs: 600_000, waited: 0, gaveUp: 0 }
async function idle() {
  const t0 = performance.now()
  let load = await loadOf()
  while (load > quiet.max && performance.now() - t0 < quiet.waitMs) {
    await new Promise((r) => setTimeout(r, 1500))
    load = await loadOf()
  }
  const took = performance.now() - t0
  if (took > 1000) quiet.waited += took
  if (load > quiet.max) quiet.gaveUp++
  return load
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

function parseArgs(argv) {
  const args = {
    dist: resolve(root, 'apps/web/dist'),
    baseline: null,
    builds: null,
    port: 5281,
    device: 'ipad-landscape',
    motion: 'normal',
    mode: 'default',
    book: 'paired-long',
    privateEpub: process.env.YUIBOOK_PRIVATE_EPUB || null,
    trials: 5,
    scenarios: 'core',
    only: null,
    out: null,
    keepSeed: null,
    trace: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = argv[i + 1]
    if (k === '--dist' && v) {
      args.dist = resolve(v)
      i++
    } else if (k === '--baseline' && v) {
      args.baseline = resolve(v)
      i++
    } else if (k === '--builds' && v) {
      args.builds = v.split(',').map((one) => {
        const [, label, path, variant] = /^([^=]+)=(.+?)(?:@(novt|norise|novt-norise))?$/.exec(one.trim()) ?? []
        if (!label || !path) throw new Error(`Bad --builds entry: ${one}`)
        return { label, dist: resolve(path), variant: variant ?? null }
      })
      i++
    } else if (k === '--port' && v) {
      args.port = Number(v)
      i++
    } else if (k === '--device' && v) {
      args.device = v
      i++
    } else if (k === '--motion' && v) {
      args.motion = v
      i++
    } else if (k === '--mode' && v) {
      args.mode = v
      i++
    } else if (k === '--book' && v) {
      args.book = v
      i++
    } else if (k === '--private-epub' && v) {
      args.privateEpub = resolve(v)
      i++
    } else if (k === '--trials' && v) {
      args.trials = Number(v)
      i++
    } else if (k === '--scenarios' && v) {
      args.scenarios = v
      i++
    } else if (k === '--only' && v) {
      args.only = new Set(
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
      i++
    } else if (k === '--out' && v) {
      args.out = resolve(v)
      i++
    } else if (k === '--max-load' && v) {
      quiet.max = Number(v)
      i++
    } else if (k === '--trace') {
      args.trace = true
    } else if (k === '--keep-seed' && v) {
      args.keepSeed = resolve(v)
      i++
    }
  }
  return args
}

function deviceConfig(name) {
  const { defaultBrowserType: _a, viewport: _b, deviceScaleFactor: _c, ...ipad } = { ...devices['iPad (gen 7)'] }
  const { defaultBrowserType: _d, viewport: _e, deviceScaleFactor: _f, ...phone } = { ...devices['Pixel 7'] }
  if (name === 'ipad-landscape') return { name, browser: 'webkit', options: { ...ipad, viewport: { width: 1180, height: 820 } }, defaultPaged: true, hasRecent: true }
  if (name === 'ipad-portrait') return { name, browser: 'webkit', options: { ...ipad, viewport: { width: 820, height: 1180 } }, defaultPaged: false, hasRecent: true }
  if (name === 'phone') return { name, browser: 'chromium', options: { ...phone, viewport: { width: 390, height: 844 } }, defaultPaged: false, hasRecent: false }
  if (name === 'phone-small') return { name, browser: 'chromium', options: { ...phone, viewport: { width: 360, height: 800 } }, defaultPaged: false, hasRecent: false }
  if (name === 'desktop') return { name, browser: 'chromium', options: { viewport: { width: 1440, height: 900 } }, defaultPaged: true, hasRecent: true }
  // 桌面滚动的主要场景，用 --mode scroll
  if (name === 'desktop-wide') return { name, browser: 'chromium', options: { viewport: { width: 1920, height: 960 } }, defaultPaged: true, hasRecent: true }
  throw new Error(`Unknown device preset: ${name}`)
}

async function startStaticServer(initialDir, port) {
  let currentDir = initialDir
  const server = createServer((req, res) => {
    const rawPath = (req.url || '/').split('?')[0] || '/'
    if (rawPath.startsWith('/api/') || rawPath.startsWith('/mcp')) {
      res.writeHead(503, { 'content-type': 'application/json' })
      res.end('{"error":"offline-perf"}')
      return
    }
    const clean = decodeURIComponent(rawPath).replace(/^\/+/, '')
    let filePath = join(currentDir, clean || 'index.html')
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(currentDir, 'index.html')
    }
    try {
      const data = readFileSync(filePath)
      const ext = extname(filePath).toLowerCase()
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'cache-control': 'no-store',
      })
      res.end(data)
    } catch {
      res.writeHead(404)
      res.end('Not Found')
    }
  })
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', done)
  })
  return {
    origin: `http://127.0.0.1:${port}`,
    setDir(dir) {
      currentDir = dir
    },
    close: () => new Promise((done) => server.close(() => done())),
  }
}

/** 统计学汇总：按方案规定的 ceil(0.95 * n) 取 P95（仅样本 >= 20 时报 P95） */
export function summarize(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b)
  const n = valid.length
  if (!n) return { n: 0, median: null, p95: null, max: null, min: null }
  const mid = Math.floor(n / 2)
  const median = n % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2
  const p95 = n >= 20 ? valid[Math.min(n - 1, Math.ceil(0.95 * n) - 1)] : null
  return {
    n,
    min: Number(valid[0].toFixed(1)),
    median: Number(median.toFixed(1)),
    p95: p95 === null ? null : Number(p95.toFixed(1)),
    max: Number(valid[n - 1].toFixed(1)),
  }
}

async function launchIsolated(devCfg, userDataDir, motion, origin, variant = null) {
  const browserType = devCfg.browser === 'webkit' ? webkit : chromium
  const ctx = await browserType.launchPersistentContext(userDataDir, {
    ...devCfg.options,
    reducedMotion: motion === 'reduced' ? 'reduce' : 'no-preference',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    serviceWorkers: 'block',
  })
  await ctx.route(
    (url) => /^(https?|wss?):$/.test(url.protocol) && url.origin !== origin,
    (route) => route.abort(),
  )
  await ctx.addInitScript((v) => {
    if (v?.includes('novt')) delete Document.prototype.startViewTransition
    if (v?.includes('norise'))
      document.addEventListener('DOMContentLoaded', () => {
        const css = document.createElement('style')
        css.textContent = '[data-testid="shelf-page"] *, [data-testid="shelf-page"] *::before { animation: none !important }'
        document.head.append(css)
      })
  }, variant)
  // 要排在后面：探针会包住自带的过场，先装探针就去不掉了
  await ctx.addInitScript(PROBE_SCRIPT, PROBE_IDS)
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  return { ctx, page }
}

/** 两章各 1,500 句：日语、英语，有没有密集注音 */
const DENSE = { 'ja-dense': { lang: 'ja', ruby: true }, 'ja-plain': { lang: 'ja', ruby: false }, 'en-dense': { lang: 'en', ruby: true }, 'en-plain': { lang: 'en', ruby: false } }

function getFixtureSpec(bookKey, privateEpubPath) {
  if (bookKey === 'paired-long') {
    const { longChapters } = pairedBooks()
    return {
      key: 'paired-long',
      bytes: longChapters,
      fileName: 'paired-long.epub',
      targets: { start: 'c001-0005', mid: 'c001-0751', end: 'c001-1440' },
      expectedChapters: 8,
      expectedSentences: 12000,
    }
  }
  if (bookKey === 'paired-short') {
    const { shortChapters } = pairedBooks()
    return {
      key: 'paired-short',
      bytes: shortChapters,
      fileName: 'paired-short.epub',
      targets: { start: 'c001-0005', mid: 'c006-0001', end: 'c010-0090' },
      expectedChapters: 80,
      expectedSentences: 12000,
    }
  }
  if (DENSE[bookKey]) {
    return { key: bookKey, bytes: denseBook(DENSE[bookKey]), fileName: `${bookKey}.epub`, targets: { start: 'c001-0005', mid: 'c001-0751', end: 'c001-1440' }, expectedChapters: 2, expectedSentences: 3000 }
  }
  if (bookKey === 'private-ja-novel') {
    if (!privateEpubPath || !existsSync(privateEpubPath)) throw new Error('Private EPUB not found')
    return {
      key: 'private-ja-novel',
      bytes: new Uint8Array(readFileSync(privateEpubPath)),
      fileName: 'private-novel.epub',
      targets: null,
      expectedChapters: null,
      expectedSentences: null,
    }
  }
  if (bookKey === 'yume') {
    return {
      key: 'yume',
      sampleBookId: 'yume',
      targets: { start: 'c001-0001', mid: 'c001-0018', end: 'c001-0035' },
    }
  }
  throw new Error(`Unknown book: ${bookKey}`)
}

async function prepareSeedProfile(devCfg, motion, mode, origin, fixture, seedDir, wide = false) {
  const { ctx, page } = await launchIsolated(devCfg, seedDir, motion, origin)
  try {
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 25_000 })
    const buildId = await page.evaluate(() => window.__perf.buildId())

    let bookId = fixture.sampleBookId || null
    let structure = null
    let targets = fixture.targets

    if (!bookId) {
      await page.getByTestId(ids.app.import).locator('visible=true').first().click()
      await page
        .getByTestId(ids.import.file)
        .locator('input[type="file"]')
        .or(page.getByTestId(ids.import.file))
        .first()
        .setInputFiles({
          name: fixture.fileName,
          mimeType: 'application/epub+zip',
          buffer: Buffer.from(fixture.bytes),
        })
      await page.getByTestId(ids.import.chapters).waitFor({ state: 'visible', timeout: 30_000 })
      await page.getByTestId(ids.import.submit).click()
      await page.getByTestId(ids.reader.page).waitFor({ state: 'visible', timeout: 45_000 })
      bookId = await page.getByTestId(ids.reader.page).getAttribute('data-id')

      const waitOutlineDone = async () => {
        const deadline = Date.now() + 120_000
        while (Date.now() < deadline) {
          const info = await page.evaluate(async (id) => {
            const db = await new Promise((res, rej) => {
              const req = indexedDB.open('yuibook-content')
              req.onsuccess = () => res(req.result)
              req.onerror = () => rej(req.error)
            })
            try {
              const rec = await new Promise((res) => {
                const tx = db.transaction('files', 'readonly')
                const g = tx.objectStore('files').get(`books/${id}/outline.json`)
                g.onsuccess = () => res(g.result?.data ?? null)
                g.onerror = () => res(null)
              })
              if (!rec?.chapters) return null
              const done = rec.chapters.filter((c) => c.done).length
              return {
                total: rec.chapters.length,
                done,
                chapters: rec.chapters.map((c) => ({ id: c.id, kind: c.kind, count: c.seconds?.length ?? 0, images: c.images ?? 0 })),
              }
            } finally {
              db.close()
            }
          }, bookId)
          if (info && info.done === info.total && info.total > 0) return info
          await page.waitForTimeout(300)
        }
        throw new Error('Timed out waiting for all chapters to finish importing')
      }
      const outline = await waitOutlineDone()
      const totalSentences = outline.chapters.reduce((n, c) => n + c.count, 0)
      const bodyChapters = outline.chapters.filter((c) => c.kind === 'body' && c.count > 0)
      const longest = bodyChapters.reduce((best, c) => (c.count > best.count ? c : best), bodyChapters[0] || outline.chapters[0])
      const images = outline.chapters.reduce((n, c) => n + c.images, 0)

      if (!targets) {
        const midNum = Math.max(1, Math.min(longest.count, Math.floor(longest.count / 2)))
        const endNum = Math.max(1, longest.count - 30)
        const pad4 = (n) => String(n).padStart(4, '0')
        targets = {
          start: `${longest.id}-${pad4(Math.min(5, longest.count))}`,
          mid: `${longest.id}-${pad4(midNum)}`,
          end: `${longest.id}-${pad4(endNum)}`,
        }
      }
      structure = {
        chapters: outline.total,
        totalSentences,
        minChapterSentences: Math.min(...outline.chapters.map((c) => c.count)),
        maxChapterSentences: Math.max(...outline.chapters.map((c) => c.count)),
        longestChapterId: longest.id,
        longestChapterSentences: longest.count,
        images,
      }
      await page.getByTestId(ids.reader.back).click()
      await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
    } else {
      structure = { chapters: 1, totalSentences: 38, sample: true }
    }

    if (wide) targets = { ...targets, ...(await pickTargets(page, bookId, targets.mid)) }

    if (!fixture.sampleBookId) {
      await page.evaluate(
        // 桌面的两组会滚出去很远再点，那一段都要有存好的解释
        async ({ id, targetIds, ahead }) => {
          const db = await new Promise((res, rej) => {
            const req = indexedDB.open('yuibook-content')
            req.onsuccess = () => res(req.result)
            req.onerror = () => rej(req.error)
          })
          try {
            const getTextPack = (ch) =>
              new Promise((res) => {
                const tx = db.transaction('files', 'readonly')
                const g = tx.objectStore('files').get(`books/${id}/text/${ch}.json`)
                g.onsuccess = () => res(g.result?.data ?? null)
                g.onerror = () => res(null)
              })
            const rows = []
            for (const sid of targetIds) {
              const ch = sid.slice(0, sid.indexOf('-'))
              const baseNum = Number.parseInt(sid.slice(sid.indexOf('-') + 1), 10)
              const pack = await getTextPack(ch)
              if (!pack?.sentences) continue
              for (let d = -12; d <= ahead; d++) {
                const n = baseNum + d
                if (n < 1) continue
                const nearId = `${ch}-${String(n).padStart(4, '0')}`
                const s = pack.sentences.find((x) => x.id === nearId)
                if (!s) continue
                rows.push({
                  key: `${id}/zh-Hans/${nearId}`,
                  bookId: id,
                  native: 'zh-Hans',
                  sentenceId: nearId,
                  text: s.text,
                  translation: `本机缓存译文（编号 ${nearId}），用于测量已缓存详解打开速度。`,
                  structure: '本句主谓结构清晰，用于本地缓存解释面板性能测试。',
                  words: s.words.map((w, idx) => ({ at: w.at, meaning: `词义${idx + 1}` })),
                  grammar: [{ id: 'ja:perf-sample', title: '〜ている', meaning: '表示状态持续', detail: '本地缓存语法条目，用于面板渲染计时。', example: '雨が降っている。' }],
                  madeAt: Date.now(),
                  model: 'fake-local-cache',
                })
              }
            }
            await new Promise((res, rej) => {
              const tx = db.transaction('explains', 'readwrite')
              const store = tx.objectStore('explains')
              for (const row of rows) store.put(row)
              tx.oncomplete = () => res()
              tx.onerror = () => rej(tx.error)
            })
          } finally {
            db.close()
          }
        },
        { id: bookId, targetIds: [targets.start, targets.mid, targets.end], ahead: wide ? 700 : 12 },
      )
    }

    await page.goto(`${origin}/read/${bookId}`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId(ids.reader.page).waitFor({ state: 'visible', timeout: 25_000 })
    await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })

    const curLayout = await page.getByTestId(ids.reader.page).getAttribute('data-layout')
    const wantPaged = mode === 'paged' ? true : mode === 'scroll' ? false : devCfg.defaultPaged
    if ((curLayout !== 'scroll') !== wantPaged) {
      const tools = page.getByTestId(ids.reader.tools)
      if (await tools.isVisible()) await tools.click()
      await page.getByTestId(ids.reader.settings).click()
      await page
        .getByTestId(ids.reader.turning)
        .and(page.locator(`[data-id="${wantPaged ? 'pages' : 'scroll'}"]`))
        .click()
      await page.getByTestId(ids.reader.settingsClose).click()
      await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })
    }

    const targetChapter = targets.mid.slice(0, targets.mid.indexOf('-'))
    const curChapter = await page.getByTestId(ids.reader.text).getAttribute('data-id')
    if (curChapter !== targetChapter) {
      await page.getByTestId(ids.reader.contents).click()
      await page
        .getByTestId(ids.reader.contentsItem)
        .and(page.locator(`[data-id="${targetChapter}"]`))
        .click()
      await page.waitForFunction(([rt, ch]) => document.querySelector(`[data-testid="${rt}"]`)?.getAttribute('data-id') === ch, [ids.reader.text, targetChapter], { timeout: 20_000 })
      await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })
    }

    const jumpAndMark = async (sid, addMark) => {
      if (fixture.key === 'paired-long' || fixture.key === 'paired-short' || DENSE[fixture.key]) {
        const chNum = Number.parseInt(sid.slice(1, sid.indexOf('-')), 10)
        const sNum = Number.parseInt(sid.slice(sid.indexOf('-') + 1), 10)
        const unit = fixture.key === 'paired-short' ? chNum - 1 : (chNum - 1) * 10 + Math.floor((sNum - 1) / 150)
        const posInUnit = (sNum - 1) % 150
        // 密集注音那几本一章一个标题，后面的句子从 1 起编号
        const mark = (chNum - 1) * 1499 + sNum - 1
        const query = DENSE[fixture.key] ? (DENSE[fixture.key].lang === 'en' ? `note ${mark})` : `記録${mark}）`) : posInUnit === 0 ? `第${unit + 1}節　雨と記憶` : `記録${unit * 149 + posInUnit}`
        const tools = page.getByTestId(ids.reader.tools)
        if (await tools.isVisible()) await tools.click()
        await page.getByTestId(ids.reader.find).click()
        await page.getByTestId(ids.reader.findInput).fill(query)
        const item = page
          .getByTestId(ids.reader.findItem)
          .and(page.locator(`[data-id="${sid}"]`))
          .first()
        await item.waitFor({ state: 'visible', timeout: 15_000 })
        await item.click()
        const closeBtn = page.getByTestId(ids.reader.close)
        if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click()
        await page
          .getByTestId(ids.reader.findPanel)
          .waitFor({ state: 'hidden', timeout: 5000 })
          .catch(() => {})
      } else {
        await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })
        const isScroll = (await page.getByTestId(ids.reader.page).getAttribute('data-layout')) === 'scroll'
        if (isScroll) {
          // 长章只画着眼前几份，远处的一句要一段一段滚过去才有
          await bringTo(page, sid)
        } else {
          for (let step = 0; step < 120; step++) {
            const vis = await page.evaluate((id) => window.__perf.sentenceVisibleInViewport(id).ok, sid)
            if (vis) break
            await page.keyboard.press('ArrowRight')
            await page.waitForTimeout(30)
          }
        }
      }
      await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })
      await page.waitForTimeout(450)
      if (addMark) {
        if ((await page.getByTestId(ids.reader.page).getAttribute('data-layout')) === 'scroll') {
          await page.getByTestId(ids.reader.scroller).evaluate((el) => el.scrollBy(0, -80))
          await page.waitForTimeout(150)
        }
        const bmBtn = page.getByTestId(ids.reader.bookmark)
        const pressed = await bmBtn.getAttribute('aria-pressed')
        if (pressed !== 'true') await page.keyboard.press('b')
        await page.waitForTimeout(150)
      }
    }

    await jumpAndMark(targets.start, true)
    await jumpAndMark(targets.end, true)
    await jumpAndMark(targets.mid, true)

    await page.waitForTimeout(700)
    const settled = await page.evaluate(() => {
      const T = window.__perf.ids
      const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
      const layout = stage?.getAttribute('data-layout')
      const runs = stage?.querySelectorAll('[data-run]').length ?? 0
      const sentences = stage?.querySelectorAll(`[data-testid="${T.readerSentence}"]`).length ?? 0
      const words = stage?.querySelectorAll(`[data-testid="${T.readerWord}"]`).length ?? 0
      let visibleSentence = null
      for (const el of stage?.querySelectorAll(`[data-testid="${T.readerSentence}"]`) ?? []) {
        const r = el.getClientRects()[0]
        if (r && r.width > 1 && r.height > 1 && r.left >= 0 && r.right <= innerWidth && r.top >= 40 && r.bottom <= innerHeight - 40) {
          visibleSentence = el.getAttribute('data-id')
          break
        }
      }
      const lpRaw = localStorage.getItem('yuibook.lastPages')
      return { layout, runs, sentences, words, visibleSentence, hasLastPage: Boolean(lpRaw && lpRaw !== '[]') }
    })

    if (settled.layout === 'scroll') {
      await page.getByTestId(ids.reader.scroller).evaluate((el) => el.scrollBy(0, -80))
      await page.waitForTimeout(150)
    }
    await page.getByTestId(ids.reader.back).click()
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForTimeout(600)

    return {
      buildId,
      bookId,
      structure: { ...structure, mountedRunsFullChapter: settled.runs, mountedSentencesFullChapter: settled.sentences, mountedWordsFullChapter: settled.words },
      targets: { ...targets, midVisible: settled.visibleSentence || targets.mid },
      actualLayout: settled.layout,
      hasLastPage: settled.hasLastPage,
    }
  } finally {
    await ctx.close()
  }
}

/** 先装好探针再点，最早的几帧也算得进去 */
async function measureOpenAction(page, targetId, triggerFn, { timeoutMs = 15_000 } = {}) {
  // 上一次合上的书在过场以后一份一份拆，拆完了再量下一次
  await page.waitForFunction(() => !document.querySelector('[data-closed]'), null, { timeout: 5000 })
  await page.evaluate((opts) => void window.__perf.arm('open', opts), { targetId, timeout: timeoutMs })
  await triggerFn()
  return page.evaluate(() => window.__perf.result())
}

async function measureExitAction(page, triggerFn) {
  await page.evaluate((opts) => void window.__perf.arm('exit', opts), { timeout: 10_000, tail: 150 })
  await triggerFn()
  return page.evaluate(() => window.__perf.result())
}

async function measureTurn(page, key) {
  await page.evaluate((delta) => void window.__perf.armTurn(delta), key === 'ArrowRight' ? 1 : -1)
  await page.keyboard.press(key)
  return page.evaluate(() => window.__perf.result())
}

/** 从书架上的哪里进书 */
const entryOf = (page, entry, bookId) => (entry === 'continue' ? page.getByTestId(ids.shelf.read) : entry === 'recent' ? page.getByTestId(ids.app.recent).and(page.locator(`[data-id="${bookId}"]`)) : page.getByTestId(ids.shelf.bookCover).and(page.locator(`[data-id="${bookId}"]`))).first()

/**
 * 每次都是新开的浏览器和一份新的资料。
 * miss 去掉存着的排版；idle 是书架出来以后等多久再点，0 是刚启动就点。
 */
const COLD = {
  'cold-launch-cover-hit': { entry: 'cover', miss: false, idle: 0 },
  'cold-launch-cover-miss': { entry: 'cover', miss: true, idle: 0 },
  'first-open-miss': { entry: 'cover', miss: true, idle: 500 },
  'reopen-restarted-hit': { entry: 'cover', miss: false, idle: 500 },
  'cold-continue-hit': { entry: 'continue', miss: false, idle: 0 },
  'cold-continue-miss': { entry: 'continue', miss: true, idle: 0 },
  'cold-recent-hit': { entry: 'recent', miss: false, idle: 0 },
  'cold-recent-miss': { entry: 'recent', miss: true, idle: 0 },
  // 字一出来马上往回翻、往后翻
  'cold-turn-back-miss': { entry: 'cover', miss: true, idle: 500, turn: 'ArrowLeft' },
  'cold-turn-next-miss': { entry: 'cover', miss: true, idle: 500, turn: 'ArrowRight' },
  // 整章还在后面排的时候就返回；等整章排完再返回
  'exit-during-pagination': { entry: 'cover', miss: true, idle: 500, exit: 'early' },
  'exit-after-pagination': { entry: 'cover', miss: true, idle: 500, exit: 'settled' },
  // 整章排到一半就合上，再点开同一本
  'reopen-unfinished': { entry: 'cover', miss: true, idle: 500, exit: 'early', again: true },
}
const CORE_COLD = new Set(['cold-launch-cover-hit', 'cold-launch-cover-miss', 'first-open-miss', 'reopen-restarted-hit'])
const coldScenarios = (args, meta, devCfg) =>
  Object.keys(COLD).filter((name) => {
    const c = COLD[name]
    if (c.miss && meta.actualLayout === 'scroll') return false
    if (c.entry === 'recent' && !devCfg.hasRecent) return false
    return args.only ? args.only.has(name) : args.scenarios === 'all' || (args.scenarios === 'core' && CORE_COLD.has(name))
  })

async function runColdLaunchTrial(devCfg, motion, origin, build, meta, name) {
  const { entry, miss, idle, turn, exit, again } = COLD[name]
  const trialDir = mkdtempSync(join(tmpdir(), 'yb-trial-'))
  cpSync(build.seed, trialDir, { recursive: true })
  const cacheState = meta.actualLayout === 'scroll' ? 'scroll-cold-restarted' : miss ? 'paged-cache-miss' : 'restarted-lastPage-hit'
  let ctx
  try {
    const launched = await launchIsolated(devCfg, trialDir, motion, origin, build.variant)
    ctx = launched.ctx
    const page = launched.page
    if (miss) await page.addInitScript(() => localStorage.removeItem('yuibook.lastPages'))
    const navStart = performance.now()
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
    const from = entryOf(page, entry, meta.bookId)
    await from.waitFor({ state: 'visible', timeout: 40_000 })
    const bootToClickableMs = Number((performance.now() - navStart).toFixed(1))
    const buildId = await page.evaluate(() => window.__perf.buildId())
    if (idle > 0) await page.waitForTimeout(idle)
    if (turn) {
      await from.click()
      await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 15_000 })
      return { ...(await measureTurn(page, turn)), buildId, cacheState }
    }
    if (exit) {
      await from.click()
      await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 15_000 })
      // 过场放完、点得到返回
      if (exit === 'settled') await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 30_000 })
      await page.waitForTimeout(450)
      const stateAtExit = await page.getByTestId(ids.reader.page).getAttribute('data-state')
      const back = page.getByTestId(ids.reader.back)
      const left = await measureExitAction(page, () => back.click())
      if (!again) return { ...left, buildId, cacheState, stateAtExit }
      await page.waitForTimeout(300)
      return { ...(await measureOpenAction(page, meta.targets.midVisible, () => from.click())), buildId, cacheState: 'unfinished', stateAtExit }
    }
    const openRes = await measureOpenAction(page, meta.targets.midVisible, () => from.click())
    return { ...openRes, bootToClickableMs, buildId, cacheState }
  } catch (err) {
    return { ok: false, failReason: `launch:${err?.name || 'error'}`, cacheState }
  } finally {
    if (ctx) await ctx.close().catch(() => {})
    await new Promise((r) => setTimeout(r, 60))
    rmSafe(trialDir)
  }
}

async function runInSessionBatch(devCfg, motion, origin, seedDir, meta, trials, scenarios, only = null, variant = null) {
  const trialDir = mkdtempSync(join(tmpdir(), 'yb-session-'))
  cpSync(seedDir, trialDir, { recursive: true })
  const { ctx, page } = await launchIsolated(devCfg, trialDir, motion, origin, variant)
  const results = {}
  const want = (name) => !only || only.has(name)
  const push = (name, row) => {
    results[name] ??= []
    results[name].push(row)
  }

  try {
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 25_000 })
    await page.waitForTimeout(500)
    const buildId = await page.evaluate(() => window.__perf.buildId())
    const isPaged = meta.actualLayout !== 'scroll'

    const prepareCover = async () => {
      const c = page
        .getByTestId(ids.shelf.bookCover)
        .and(page.locator(`[data-id="${meta.bookId}"]`))
        .first()
      await c.scrollIntoViewIfNeeded()
      await page.waitForTimeout(40)
      return c
    }
    const openCover = async () => {
      const c = await prepareCover()
      await c.click()
    }
    const wakeHeader = async () => {
      if (isPaged) return
      const back = page.getByTestId(ids.reader.back)
      if (await back.isVisible().catch(() => false)) {
        const box = await back.boundingBox().catch(() => null)
        if (box && box.y >= 0) return
      }
      await page.getByTestId(ids.reader.scroller).evaluate((el) => {
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        el.scrollBy(0, -120)
      })
      await page.waitForTimeout(160)
    }
    await openCover()
    await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 20_000 })
    await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 20_000 })
    await wakeHeader()
    await page.getByTestId(ids.reader.back).click()
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
    await page.waitForTimeout(300)

    const wantAll = scenarios === 'all' || scenarios === 'core'
    if (wantAll) {
      if (want('reopen-cover') || want('exit-back') || want('reopen-continue') || want('exit-browser-back') || want('reopen-recent')) {
        for (let i = 0; i < trials; i++) {
          if (want('reopen-cover') || want('exit-back')) {
            const cover = await prepareCover()
            const rCover = await measureOpenAction(page, meta.targets.midVisible, () => cover.click())
            if (want('reopen-cover')) push('reopen-cover', { ...rCover, cacheState: isPaged ? 'in-session-placed-hit' : 'scroll-resident', buildId })

            await wakeHeader()
            const rExit = await measureExitAction(page, () => page.getByTestId(ids.reader.back).click())
            if (want('exit-back')) push('exit-back', { ...rExit, buildId })
            await page.waitForTimeout(100)
          }

          if (want('reopen-continue') || want('exit-browser-back')) {
            const readBtn = page.getByTestId(ids.shelf.read)
            if (await readBtn.isVisible().catch(() => false)) {
              await page.evaluate(() => {
                const shelf = document.querySelector(`[data-testid="${window.__perf.ids.shelfPage}"]`)
                ;(shelf?.closest('main') || shelf)?.scrollTo(0, 0)
              })
              await page.waitForTimeout(50)
              const rCont = await measureOpenAction(page, meta.targets.midVisible, () => readBtn.click())
              if (want('reopen-continue')) push('reopen-continue', { ...rCont, cacheState: isPaged ? 'in-session-placed-hit' : 'scroll-resident', buildId })
              const rGoBack = await measureExitAction(page, () => page.evaluate(() => window.__perf.goBack()))
              if (want('exit-browser-back')) push('exit-browser-back', { ...rGoBack, buildId })
              await page.waitForTimeout(100)
            }
          }

          if (devCfg.hasRecent && want('reopen-recent')) {
            const recentBtn = page
              .getByTestId(ids.app.recent)
              .and(page.locator(`[data-id="${meta.bookId}"]`))
              .first()
            if (await recentBtn.isVisible().catch(() => false)) {
              const rRecent = await measureOpenAction(page, meta.targets.midVisible, () => recentBtn.click())
              push('reopen-recent', { ...rRecent, cacheState: isPaged ? 'in-session-placed-hit' : 'scroll-resident', buildId })
              await wakeHeader()
              await page.getByTestId(ids.reader.back).click()
              await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
              await page.waitForTimeout(100)
            }
          }
        }
      }

      if (want('input-during-open')) {
        for (let i = 0; i < Math.min(trials, 30); i++) {
          const cover = await prepareCover()
          await cover.click()
          await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 15_000 })
          if (isPaged) {
            const turnRes = await measureTurn(page, 'ArrowRight')
            push('input-during-open', { ...turnRes, buildId })
            await page.keyboard.press('ArrowLeft')
            await page.waitForTimeout(100)
          } else {
            await wakeHeader()
            const rQuickExit = await measureExitAction(page, () => page.getByTestId(ids.reader.back).click())
            push('input-during-open', { ...rQuickExit, buildId })
            await page.waitForTimeout(100)
            continue
          }
          await page.getByTestId(ids.reader.back).click()
          await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
          await page.waitForTimeout(100)
        }
      }

      if (want('page-turn') || want('scroll-read') || want('distant-jump-hit') || want('tap-sentence') || want('open-cached-explain') || want('drag-divider')) {
        await openCover()
        await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 20_000 })
        await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 20_000 })

        if (isPaged && want('page-turn')) {
          const turnCount = trials
          for (let i = 0; i < turnCount; i++) {
            const dir = i % 2 === 0 ? 'ArrowRight' : 'ArrowLeft'
            const res = await measureTurn(page, dir)
            push('page-turn', { ...res, buildId })
          }
        } else if (!isPaged && want('scroll-read')) {
          const scrollCount = trials
          for (let i = 0; i < scrollCount; i++) {
            const dir = i % 2 === 0 ? 1 : -1
            const t0 = await page.evaluate(() => window.__perf.startWindow())
            const res = await page.evaluate(
              async ({ sign, fallbackT0 }) => {
                const scroller = document.querySelector(`[data-testid="${window.__perf.ids.readerScroller}"]`)
                for (let s = 0; s < 12; s++) {
                  scroller?.scrollBy(0, sign * 90)
                  await new Promise((r) => requestAnimationFrame(r))
                }
                await new Promise((r) => setTimeout(r, 100))
                const win = window.__perf.stopWindow(fallbackT0)
                return { ok: true, longestStallMs: win.longestStallMs, pctUnder20ms: win.pctUnder20ms, stalls50ms: win.stalls50ms, longTaskMaxMs: win.longTaskMaxMs, dom: window.__perf.domStats() }
              },
              { sign: dir, fallbackT0: t0 },
            )
            push('scroll-read', { ...res, buildId })
          }
          if (scrollCount % 2 === 1) {
            await page.getByTestId(ids.reader.scroller).evaluate((el) => el.scrollBy(0, -12 * 90))
            await page.waitForTimeout(150)
          }
        }

        if (want('distant-jump-hit')) {
          const jumpCycles = Math.max(1, Math.min(trials, 4))
          for (let i = 0; i < jumpCycles; i++) {
            for (const targetId of [meta.targets.end, meta.targets.start, meta.targets.mid]) {
              await wakeHeader()
              await page.getByTestId(ids.reader.contents).click()
              const tab = page.getByTestId(ids.reader.contentsTab).and(page.locator('[data-id="bookmarks"]'))
              if (await tab.isVisible().catch(() => false)) await tab.click()
              const bmItem = page
                .getByTestId(ids.reader.bookmarkItem)
                .and(page.locator(`[data-id="${targetId}"]`))
                .first()
              if (!(await bmItem.isVisible().catch(() => false))) {
                await page.keyboard.press('Escape')
                continue
              }
              const t0 = await page.evaluate(() => window.__perf.startWindow())
              await bmItem.click()
              const jumpRes = await page.evaluate(
                async ({ id, fallbackT0 }) => {
                  const start = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
                  let usableMs = null
                  const deadline = performance.now() + 8000
                  while (performance.now() < deadline) {
                    await new Promise((r) => requestAnimationFrame(r))
                    if (window.__perf.sentenceVisibleInViewport(id).ok) {
                      await new Promise((r) => requestAnimationFrame(r))
                      usableMs = performance.now() - start
                      break
                    }
                  }
                  await new Promise((r) => setTimeout(r, 150))
                  const win = window.__perf.stopWindow(start)
                  return { ok: usableMs !== null, targetId: id, usableMs: usableMs === null ? null : Number(usableMs.toFixed(1)), longestStallMs: win.longestStallMs, longTaskMaxMs: win.longTaskMaxMs }
                },
                { id: targetId, fallbackT0: t0 },
              )
              push('distant-jump-hit', { ...jumpRes, buildId })
            }
          }
        }

        if (want('tap-sentence') || want('open-cached-explain') || want('drag-divider')) {
          const explainTarget = meta.targets.midVisible
          if (!isPaged) {
            const visibleNow = await page.evaluate((id) => window.__perf.sentenceVisibleInViewport(id).ok, explainTarget)
            if (!visibleNow) {
              await wakeHeader()
              await page.getByTestId(ids.reader.contents).click()
              const tab = page.getByTestId(ids.reader.contentsTab).and(page.locator('[data-id="bookmarks"]'))
              if (await tab.isVisible().catch(() => false)) await tab.click()
              const bm = page
                .getByTestId(ids.reader.bookmarkItem)
                .and(page.locator(`[data-id="${meta.targets.mid}"]`))
                .first()
              if (await bm.isVisible().catch(() => false)) {
                await bm.click()
                await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.mid, { timeout: 8000 }).catch(() => {})
              } else {
                await page.keyboard.press('Escape')
              }
            }
            await page
              .locator(`[data-testid="${ids.reader.sentence}"][data-id="${explainTarget}"]`)
              .first()
              .scrollIntoViewIfNeeded()
              .catch(() => {})
            await page.waitForTimeout(120)
          }
          const activeTarget = (await page
            .locator(`[data-testid="${ids.reader.sentence}"][data-id="${explainTarget}"] [data-testid="${ids.reader.word}"]`)
            .first()
            .isVisible()
            .catch(() => false))
            ? explainTarget
            : meta.targets.mid
          const explainCycles = trials
          for (let i = 0; i < explainCycles; i++) {
            const wordLoc = page.locator(`[data-testid="${ids.reader.sentence}"][data-id="${activeTarget}"] [data-testid="${ids.reader.word}"]`).first()
            if (!(await wordLoc.isVisible().catch(() => false))) break
            const tTap = await page.evaluate(() => window.__perf.startWindow())
            await wordLoc.click()
            const tapRes = await page.evaluate(
              async ({ id, fallbackT0 }) => {
                const T = window.__perf.ids
                const start = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
                let highlightMs = null
                const deadline = performance.now() + 3000
                while (performance.now() < deadline) {
                  await new Promise((r) => requestAnimationFrame(r))
                  const s = document.querySelector(`[data-testid="${T.readerSentence}"][data-id="${CSS.escape(id)}"]`)
                  if (s?.hasAttribute('data-on') || document.querySelector(`[data-testid="${T.readerActions}"]`)) {
                    highlightMs = performance.now() - start
                    break
                  }
                }
                const win = window.__perf.stopWindow(start)
                return { ok: highlightMs !== null, usableMs: highlightMs === null ? null : Number(highlightMs.toFixed(1)), longestStallMs: win.longestStallMs }
              },
              { id: activeTarget, fallbackT0: tTap },
            )
            if (want('tap-sentence')) push('tap-sentence', { ...tapRes, buildId })

            const explainBtn = page.getByTestId(ids.reader.explain)
            if ((want('open-cached-explain') || want('drag-divider')) && (await explainBtn.isVisible().catch(() => false))) {
              const tEx = await page.evaluate(() => window.__perf.startWindow())
              await explainBtn.click()
              const exRes = await page.evaluate(
                async ({ id, fallbackT0 }) => {
                  const T = window.__perf.ids
                  const start = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
                  let usableMs = null
                  let failReason = null
                  const deadline = performance.now() + 5000
                  while (performance.now() < deadline) {
                    await new Promise((r) => requestAnimationFrame(r))
                    const panel = document.querySelector(`[data-testid="${T.readerAnalysis}"]`)
                    const tr = document.querySelector(`[data-testid="${T.readerTranslation}"]`)
                    const firstWord = document.querySelector(`[data-testid="${T.readerWordItem}"], [data-testid="${T.readerParticle}"]`)
                    const study = panel?.querySelector('[data-study]')
                    if (panel?.getAttribute('data-id') === id && tr?.textContent?.trim() && firstWord) {
                      const trR = tr.getBoundingClientRect()
                      const wR = firstWord.getBoundingClientRect()
                      if (trR.height > 0 && wR.height > 0 && (study?.scrollTop ?? 0) === 0) {
                        await new Promise((r) => requestAnimationFrame(r))
                        usableMs = performance.now() - start
                        break
                      }
                    }
                  }
                  if (usableMs === null) failReason = 'explain-timeout'
                  await new Promise((r) => setTimeout(r, 100))
                  const win = window.__perf.stopWindow(start)
                  return { ok: failReason === null, failReason, usableMs: usableMs === null ? null : Number(usableMs.toFixed(1)), longestStallMs: win.longestStallMs, longTaskMaxMs: win.longTaskMaxMs }
                },
                { id: activeTarget, fallbackT0: tEx },
              )
              if (want('open-cached-explain')) push('open-cached-explain', { ...exRes, buildId })

              if (want('drag-divider') && i < Math.min(trials, 10)) {
                const grip = page.getByTestId(ids.reader.grip).or(page.getByTestId(ids.reader.sheetHandle)).first()
                const box = await grip.boundingBox()
                if (box) {
                  const vertical = await page
                    .getByTestId(ids.reader.grip)
                    .isVisible()
                    .catch(() => false)
                  const cx = box.x + box.width / 2
                  const cy = box.y + box.height / 2
                  const tDrag = await page.evaluate(() => window.__perf.startWindow())
                  await page.mouse.move(cx, cy)
                  await page.mouse.down()
                  for (let step = 1; step <= 10; step++) {
                    const delta = (step <= 5 ? step : 10 - step) * 18
                    await page.mouse.move(vertical ? cx - delta : cx, vertical ? cy : cy - delta)
                    await page.waitForTimeout(16)
                  }
                  await page.mouse.up()
                  await page.waitForTimeout(150)
                  const dragWin = await page.evaluate((t0) => window.__perf.stopWindow(t0), tDrag)
                  push('drag-divider', { ok: true, longestStallMs: dragWin.longestStallMs, pctUnder20ms: dragWin.pctUnder20ms, stalls50ms: dragWin.stalls50ms, longTaskMaxMs: dragWin.longTaskMaxMs, buildId })
                }
              }

              await page.getByTestId(ids.reader.close).click()
              await page
                .getByTestId(ids.reader.analysis)
                .waitFor({ state: 'hidden', timeout: 5000 })
                .catch(() => {})
              await page.waitForTimeout(80)
            }
          }
        }
      }
    }

    if (scenarios === 'all' || scenarios === 'soak') {
      const enterExits = []
      const turns = []
      await page
        .getByTestId(ids.reader.back)
        .click()
        .catch(() => {})
      await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
      for (let c = 0; c < 20; c++) {
        const cover = await prepareCover()
        const o = await measureOpenAction(page, meta.targets.midVisible, () => cover.click())
        await wakeHeader()
        const e = await measureExitAction(page, () => page.getByTestId(ids.reader.back).click())
        enterExits.push({ cycle: c + 1, openUsableMs: o.usableMs, openStallMs: o.longestStallMs, exitUsableMs: e.usableMs, exitStallMs: e.longestStallMs, dom: o.finalDom })
      }
      await openCover()
      await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 15_000 })
      await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 20_000 })
      for (let t = 0; t < 100; t++) {
        const key = t < 50 ? 'ArrowRight' : 'ArrowLeft'
        const t0 = await page.evaluate(() => window.__perf.startWindow())
        if (isPaged) await page.keyboard.press(key)
        else await page.getByTestId(ids.reader.scroller).evaluate((el, d) => el.scrollBy(0, d), t < 50 ? 320 : -320)
        await page.waitForTimeout(40)
        const win = await page.evaluate((start) => ({ ...window.__perf.stopWindow(start), dom: window.__perf.domStats() }), t0)
        turns.push({ step: t + 1, longestStallMs: win.longestStallMs, dom: win.dom })
      }
      results['soak-summary'] = {
        enterExitFirst5Open: summarize(enterExits.slice(0, 5).map((x) => x.openUsableMs)),
        enterExitLast5Open: summarize(enterExits.slice(-5).map((x) => x.openUsableMs)),
        enterExitFirst5Exit: summarize(enterExits.slice(0, 5).map((x) => x.exitUsableMs)),
        enterExitLast5Exit: summarize(enterExits.slice(-5).map((x) => x.exitUsableMs)),
        turnFirst10Stall: summarize(turns.slice(0, 10).map((x) => x.longestStallMs)),
        turnLast10Stall: summarize(turns.slice(-10).map((x) => x.longestStallMs)),
        initialDom: turns[0]?.dom,
        finalDom: turns.at(-1)?.dom,
      }
    }
  } finally {
    await ctx.close()
    rmSafe(trialDir)
  }
  return results
}

async function runDiagnose(origin, seedDir, meta) {
  const trialDir = mkdtempSync(join(tmpdir(), 'yb-diag-'))
  cpSync(seedDir, trialDir, { recursive: true })
  const devCfg = deviceConfig('desktop')
  const { ctx, page } = await launchIsolated(devCfg, trialDir, 'normal', origin)
  try {
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Performance.enable')

    const profilePhase = async (name, fn) => {
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
      const m0 = await cdp.send('Performance.getMetrics')
      await cdp.send('Profiler.start')
      const t0 = performance.now()
      const out = await fn()
      const wallMs = Number((performance.now() - t0).toFixed(1))
      const { profile } = await cdp.send('Profiler.stop')
      const m1 = await cdp.send('Performance.getMetrics')
      const diffMetrics = {}
      const map0 = Object.fromEntries(m0.metrics.map((m) => [m.name, m.value]))
      for (const m of m1.metrics) {
        if (['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration', 'LayoutCount', 'RecalcStyleCount', 'JSHeapUsedSize', 'Nodes'].includes(m.name)) {
          const delta = m.name === 'JSHeapUsedSize' || m.name === 'Nodes' ? m.value : (m.value - (map0[m.name] ?? 0)) * (m.name.endsWith('Duration') ? 1000 : 1)
          diffMetrics[m.name] = Number(delta.toFixed(2))
        }
      }
      const selfUs = new Map()
      const nodesById = new Map(profile.nodes.map((n) => [n.id, n]))
      const samples = profile.samples || []
      const deltas = profile.timeDeltas || []
      for (let i = 0; i < samples.length; i++) {
        const node = nodesById.get(samples[i])
        const cf = node?.callFrame
        const label = cf ? `${cf.functionName || '(anon)'}@${(cf.url || '').split('/').pop()}:${cf.lineNumber}:${cf.columnNumber}` : '(unknown)'
        selfUs.set(label, (selfUs.get(label) ?? 0) + (deltas[i] ?? 0))
      }
      const topFunctions = [...selfUs.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([fnName, us]) => ({ fn: fnName, selfMs: Number((us / 1000).toFixed(1)) }))
      return { phase: name, wallMs, metrics: diffMetrics, topFunctions, out }
    }

    const phases = []
    phases.push(
      await profilePhase('cold-launch-to-cover-open', async () => {
        await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
        const cover = page
          .getByTestId(ids.shelf.bookCover)
          .and(page.locator(`[data-id="${meta.bookId}"]`))
          .first()
        await cover.waitFor({ state: 'visible', timeout: 25_000 })
        await cover.scrollIntoViewIfNeeded()
        return measureOpenAction(page, meta.targets.midVisible, () => cover.click())
      }),
    )
    phases.push(
      await profilePhase('exit-back-to-shelf', async () => {
        return measureExitAction(page, () => page.getByTestId(ids.reader.back).click())
      }),
    )
    await page.waitForTimeout(300)
    phases.push(
      await profilePhase('warm-reopen-cover', async () => {
        const cover = page
          .getByTestId(ids.shelf.bookCover)
          .and(page.locator(`[data-id="${meta.bookId}"]`))
          .first()
        return measureOpenAction(page, meta.targets.midVisible, () => cover.click())
      }),
    )
    phases.push(
      await profilePhase('page-turns-10x', async () => {
        for (let i = 0; i < 10; i++) {
          await page.keyboard.press(i % 2 === 0 ? 'ArrowRight' : 'ArrowLeft')
          await page.waitForTimeout(80)
        }
        return true
      }),
    )
    // 离开页面时会把排版存下来，所以要在下一次打开的最前面去掉
    await page.addInitScript(() => localStorage.removeItem('yuibook.lastPages'))
    await page.getByTestId(ids.reader.back).click()
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
    phases.push(
      await profilePhase('restarted-miss-open', async () => {
        await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
        const cover = page
          .getByTestId(ids.shelf.bookCover)
          .and(page.locator(`[data-id="${meta.bookId}"]`))
          .first()
        await cover.waitFor({ state: 'visible', timeout: 25_000 })
        await page.waitForTimeout(400)
        return measureOpenAction(page, meta.targets.midVisible, () => cover.click())
      }),
    )
    return phases
  } finally {
    await ctx.close()
    rmSafe(trialDir)
  }
}

/** 一组新开的浏览器。成对地跑：两个版本都做成的才算一对，缺了就补跑，最多多跑两对 */
async function runDesktop(args, server, devCfg, meta, builds, turnOf, push) {
  const once = async (b, name, options) => {
    const trialDir = mkdtempSync(join(tmpdir(), 'yb-desk-'))
    cpSync(b.seed, trialDir, { recursive: true })
    server.setDir(b.dist)
    const load = await idle()
    let ctx
    try {
      const launched = await launchIsolated(devCfg, trialDir, args.motion, server.origin, b.variant)
      ctx = launched.ctx
      const rows = await runDesktopTrial(ctx, launched.page, server.origin, meta, name, options)
      for (const [scenario, row] of rows) push(b, scenario, { ...row, load })
      return rows.length > 1 && rows.every(([, r]) => r.ok)
    } finally {
      if (ctx) await ctx.close().catch(() => {})
      await new Promise((r) => setTimeout(r, 60))
      rmSafe(trialDir)
    }
  }
  for (const name of [...args.only].filter((n) => DESKTOP.has(n))) {
    let pairs = 0
    for (let i = 0; pairs < args.trials && i < args.trials + 2; i++) {
      process.stderr.write(`[perf] ${name} ${i + 1} (valid ${pairs}/${args.trials})\n`)
      const done = []
      for (const b of turnOf(i)) done.push(await once(b, name))
      if (done.every(Boolean)) pairs++
    }
    if (args.trials && name === 'scroll-boundary') for (const b of builds) await once(b, name, { audit: true })
  }
  if (args.trace) for (const b of builds) await once(b, 'trace', { trace: true })
}

const PHASES = ['navMs', 'snapStartMs', 'snapDoneMs', 'commitMs', 'frameMs', 'snapReadyMs', 'moveMs', 'snapEndMs']
const FIELDS = [
  'feedbackMs',
  'textMs',
  'clearMs',
  'interactiveMs',
  'animEndMs',
  'backfillEndMs',
  'usableMs',
  'animStallMs',
  'animPctUnder20ms',
  'laterStallMs',
  'longestStallMs',
  'longTaskMaxMs',
  'pctUnder20ms',
  'bootToClickableMs',
  'measuredBlocks',
  'reusedBlocks',
  'waitMs',
  'costMs',
  'batches',
  'worstBatchMs',
  'mountedBlocks',
  'peakNodes',
  'peakHeapMB',
  ...DESKTOP_FIELDS,
]
function aggregateGroup(rows) {
  const failures = rows.filter((r) => !r.ok)
  const okRows = rows.filter((r) => r.ok)
  const tally = (pick) => {
    const out = {}
    for (const r of rows) {
      const key = pick(r)
      if (key) out[key] = (out[key] ?? 0) + 1
    }
    return out
  }
  const out = {
    total: rows.length,
    ok: okRows.length,
    failures: failures.length,
    failureReasons: tally((r) => (r.ok ? null : r.failReason)),
    cacheStates: [...new Set(rows.map((r) => r.cacheState).filter(Boolean))],
    /** 应用自己说的缓存路径。旧版本不说，留空 */
    paths: tally((r) => r.path),
    estimates: tally((r) => r.estimate && String(r.estimate).split(':')[0]),
  }
  for (const f of FIELDS) {
    const v = summarize(okRows.map((r) => r[f]))
    if (v.n) out[f] = v
  }
  for (const f of PHASES) {
    const v = summarize(okRows.map((r) => r.phases?.[f]))
    if (v.n) out.phases = { ...out.phases, [f]: v }
  }
  for (const f of ['scrollDeltaPx', 'anchorFirstPx', 'anchorShiftPx']) {
    const v = summarize(okRows.map((r) => (typeof r[f] === 'number' ? Math.abs(r[f]) : null)))
    if (v.n) out[f] = v
  }
  const stalls = okRows.map((r) => r.stalls50ms ?? r.gaps?.length).filter((x) => typeof x === 'number')
  if (stalls.length) out.stalls50msTotal = stalls.reduce((n, x) => n + x, 0)
  for (const [name, pick] of [
    ['initialMountedRuns', (r) => r.initialDom?.runs],
    ['finalMountedRuns', (r) => r.finalDom?.runs],
    ['finalReaderNodes', (r) => r.finalDom?.readerNodes],
  ]) {
    const v = summarize(okRows.map(pick))
    if (v.n) out[name] = v
  }
  return out
}
/** 给人看的一张表：每行一个版本的一种操作 */
function table(results) {
  const cols = ['ok/n', 'feedback', 'text', 'interactive', 'animEnd', 'backfill', 'animStall', 'laterStall', 'blocks', 'nodes']
  const cell = (v) => (v?.n ? `${v.median}/${v.p95 ?? '-'}/${v.max}` : '-')
  const lines = [`scenario | build | ${cols.join(' | ')}   (median/P95/worst)`]
  const labels = Object.keys(results)
  const names = [...new Set(labels.flatMap((l) => Object.keys(results[l].summary ?? {})))]
  for (const name of names)
    for (const l of labels) {
      const g = results[l].summary?.[name]
      if (!g || g.total === undefined) continue
      const text = g.textMs ?? g.usableMs
      lines.push(
        [name, l, `${g.ok}/${g.total}`, cell(g.feedbackMs), cell(text), cell(g.interactiveMs), cell(g.animEndMs), cell(g.backfillEndMs), cell(g.animStallMs), cell(g.laterStallMs ?? g.longestStallMs), cell(g.measuredBlocks), cell(g.peakNodes)].join(' | ') +
          (g.failures ? `  FAIL ${JSON.stringify(g.failureReasons)}` : '') +
          (Object.keys(g.paths ?? {}).length ? `  ${JSON.stringify(g.paths)}` : ''),
      )
    }
  return lines.join('\n')
}

async function refreshSeedForBuild(devCfg, motion, origin, srcSeedDir, meta, { dist: distDir, variant }, server) {
  const outDir = mkdtempSync(join(tmpdir(), 'yb-seed-ref-'))
  cpSync(srcSeedDir, outDir, { recursive: true })
  if (meta.actualLayout === 'scroll') return outDir
  server.setDir(distDir)
  const { ctx, page } = await launchIsolated(devCfg, outDir, motion, origin, variant)
  try {
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
    const cover = page
      .getByTestId(ids.shelf.bookCover)
      .and(page.locator(`[data-id="${meta.bookId}"]`))
      .first()
    await cover.waitFor({ state: 'visible', timeout: 25_000 })
    await cover.scrollIntoViewIfNeeded()
    await cover.click()
    await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 25_000 })
    await page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })
    await page.waitForTimeout(350)
    await page.getByTestId(ids.reader.back).click()
    await page.getByTestId(ids.shelf.page).waitFor({ state: 'visible', timeout: 15_000 })
    await page.waitForTimeout(200)
  } finally {
    await ctx.close()
    await new Promise((r) => setTimeout(r, 250))
  }
  return outDir
}

/** 各个版本轮流跑，每一轮换一个先跑的；同一时刻只开一个浏览器 */
async function runBuilds(args, server, devCfg, seedDir, meta) {
  const builds = args.builds.map((b) => ({ ...b, raw: {}, buildId: '', seed: '' }))
  const turnOf = (i) => builds.map((_, k) => builds[(i + k) % builds.length])
  const push = (b, name, row) => {
    b.raw[name] ??= []
    b.raw[name].push(row)
    if (row.buildId) b.buildId = row.buildId
  }
  try {
    for (const b of builds) b.seed = await refreshSeedForBuild(devCfg, args.motion, server.origin, seedDir, meta, b, server)
    if (args.scenarios === 'diagnose') {
      const [b] = builds
      server.setDir(b.dist)
      return { [b.label]: { diagnose: await runDiagnose(server.origin, b.seed, meta) } }
    }
    const cold = coldScenarios(args, meta, devCfg)
    if (cold.length) {
      for (let i = 0; i < args.trials; i++) {
        process.stderr.write(`[perf] cold ${i + 1}/${args.trials}\n`)
        for (const b of turnOf(i)) {
          server.setDir(b.dist)
          for (const name of cold) {
            const load = await idle()
            push(b, name, { ...(await runColdLaunchTrial(devCfg, args.motion, server.origin, b, meta, name)), load })
          }
        }
      }
    }
    if (args.only) await runDesktop(args, server, devCfg, meta, builds, turnOf, push)
    const inSession = args.only ? [...args.only].some((n) => !COLD[n] && !DESKTOP.has(n)) : true
    if (inSession) {
      const chunks = Math.min(builds.length === 3 ? 3 : 4, args.trials)
      for (let c = 0; c < chunks; c++) {
        const n = Math.floor(args.trials / chunks) + (c < args.trials % chunks ? 1 : 0)
        for (const b of turnOf(c)) {
          process.stderr.write(`[perf] session ${c + 1}/${chunks} ${b.label} n=${n}\n`)
          server.setDir(b.dist)
          const load = await idle()
          const session = await runInSessionBatch(devCfg, args.motion, server.origin, b.seed, meta, n, c === chunks - 1 || args.scenarios !== 'all' ? args.scenarios : 'core', args.only, b.variant)
          for (const [name, v] of Object.entries(session)) {
            if (Array.isArray(v)) for (const row of v) push(b, name, { ...row, load })
            else b.raw[name] = v
          }
        }
      }
    }
    const out = {}
    for (const b of builds) {
      const summary = {}
      for (const [k, v] of Object.entries(b.raw)) summary[k] = Array.isArray(v) ? aggregateGroup(v) : v
      out[b.label] = { buildId: b.buildId, variant: b.variant, summary, raw: b.raw }
    }
    return out
  } finally {
    for (const b of builds) if (b.seed) rmSafe(b.seed)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  args.builds ??= [...(args.baseline ? [{ label: 'baseline', dist: args.baseline, variant: null }] : []), { label: args.baseline ? 'candidate' : 'single', dist: args.dist, variant: null }]
  const devCfg = deviceConfig(args.device)
  const wide = !!args.only && [...args.only].some((n) => DESKTOP.has(n))
  if (wide && (args.mode !== 'scroll' || !args.device.startsWith('desktop'))) throw new Error('scroll-boundary and direct-explain need --mode scroll and a desktop device')
  const fixture = getFixtureSpec(args.book, args.privateEpub)
  const server = await startStaticServer(args.builds[0].dist, args.port)
  const tempRoot = mkdtempSync(join(tmpdir(), 'yb-perf-seed-'))
  const seedDir = args.keepSeed || join(tempRoot, 'seed')
  const seedMetaPath = join(seedDir, 'perf-meta.json')

  try {
    let meta
    if (args.keepSeed && existsSync(seedMetaPath)) {
      meta = JSON.parse(readFileSync(seedMetaPath, 'utf8'))
      // 本机的资料跟着网址走，换了端口就读不到
      if (meta.origin !== server.origin) throw new Error(`Seed was made for ${meta.origin}; run with the same --port`)
    } else {
      meta = { ...(await prepareSeedProfile(devCfg, args.motion, args.mode, server.origin, fixture, seedDir, wide)), origin: server.origin }
      if (args.keepSeed) writeFileSync(seedMetaPath, JSON.stringify(meta, null, 2))
    }

    const env = {
      os: `${platform()} ${release()}`,
      cpu: cpus()[0]?.model || 'unknown',
      cores: cpus().length,
      device: args.device,
      browser: devCfg.browser,
      viewport: devCfg.options.viewport,
      motion: args.motion,
      actualLayout: meta.actualLayout,
      book: fixture.key,
      structure: meta.structure,
      trials: args.trials,
      scenarios: args.scenarios,
      simulatedDevice: true,
      note: 'Simulated Playwright viewport/engine; physical iPad validation required separately.',
    }

    const report = {
      timestamp: new Date().toISOString(),
      env,
      results: await runBuilds(args, server, devCfg, seedDir, meta),
    }

    // 原始数据一行一次，方便复核；屏幕上只印汇总
    report.env.quiet = { maxLoad: quiet.max, waitedMs: Math.round(quiet.waited), gaveUp: quiet.gaveUp }
    if (args.out) writeFileSync(args.out, JSON.stringify(report))
    console.log(JSON.stringify(report.env))
    console.log(args.scenarios === 'diagnose' ? JSON.stringify(report.results, null, 1) : [table(report.results), ...(wide ? [desktopTable(report.results)] : [])].join('\n'))
  } finally {
    await server.close()
    rmSafe(tempRoot)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
