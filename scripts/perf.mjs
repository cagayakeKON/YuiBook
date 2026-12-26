/**
 * 阅读器性能基线与对照采集工具（离线、串行、无外部请求、无付费调用）。
 *
 * 用法示例：
 *   node scripts/perf.mjs --dist apps/web/dist --device ipad-landscape --book paired-long --trials 30
 *   node scripts/perf.mjs --baseline <基线dist> --dist apps/web/dist --device ipad-landscape --book paired-long --trials 30
 *   node scripts/perf.mjs --dist apps/web/dist --device desktop --book paired-long --scenarios diagnose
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
import { pairedBooks } from '../tests/files/rain.ts'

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

const PROBE_IDS = {
  readerPage: ids.reader.page,
  readerText: ids.reader.text,
  readerScroller: ids.reader.scroller,
  readerSentence: ids.reader.sentence,
  readerWord: ids.reader.word,
  readerFolio: ids.reader.folio,
  readerActions: ids.reader.actions,
  readerAnalysis: ids.reader.analysis,
  readerTranslation: ids.reader.translation,
  readerWordItem: ids.reader.wordItem,
  readerParticle: ids.reader.particle,
  shelfPage: ids.shelf.page,
  shelfCover: ids.shelf.bookCover,
  shelfArt: ids.shelf.art,
}

/** 注入页面内的纯观测脚本（不改应用行为，基线与候选完全共用同一份探针） */
const PROBE_SCRIPT = (T) => {
  const perfProbe = {
    inputTs: 0,
    inputType: '',
    active: false,
    rafTimes: [],
    rafId: 0,
    longTasks: [],
    longTaskSupported: false,
    observer: null,
  }
  const captureInput = (e) => {
    const now = performance.now()
    const ts = typeof e.timeStamp === 'number' && e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 5000 ? e.timeStamp : now
    perfProbe.inputTs = ts
    perfProbe.inputType = e.type
  }
  for (const ev of ['pointerdown', 'click', 'keydown']) {
    window.addEventListener(ev, captureInput, { capture: true, passive: true })
  }
  try {
    if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      perfProbe.longTaskSupported = true
      perfProbe.observer = new PerformanceObserver((list) => {
        if (!perfProbe.active) return
        for (const entry of list.getEntries()) {
          perfProbe.longTasks.push({ start: entry.startTime, duration: entry.duration })
        }
      })
      perfProbe.observer.observe({ type: 'longtask', buffered: false })
    }
  } catch {
    perfProbe.longTaskSupported = false
  }
  const tick = (t) => {
    if (!perfProbe.active) return
    perfProbe.rafTimes.push(t)
    perfProbe.rafId = requestAnimationFrame(tick)
  }
  const startWindow = () => {
    perfProbe.active = true
    perfProbe.rafTimes = []
    perfProbe.longTasks = []
    cancelAnimationFrame(perfProbe.rafId)
    perfProbe.rafId = requestAnimationFrame(tick)
    return performance.now()
  }
  const stopWindow = (t0) => {
    perfProbe.active = false
    cancelAnimationFrame(perfProbe.rafId)
    const times = perfProbe.rafTimes
    const deltas = []
    if (times.length > 0 && t0 > 0) {
      const firstGap = times[0] - t0
      if (firstGap > 0) deltas.push(firstGap)
    }
    for (let i = 1; i < times.length; i++) deltas.push(times[i] - times[i - 1])
    const longestStallMs = deltas.length ? Math.max(...deltas) : 0
    const longTaskMaxMs = perfProbe.longTaskSupported ? (perfProbe.longTasks.length ? Math.max(...perfProbe.longTasks.map((x) => x.duration)) : 0) : null
    return {
      deltas,
      frameCount: deltas.length,
      longestStallMs: Number(longestStallMs.toFixed(2)),
      longTaskMaxMs: longTaskMaxMs === null ? null : Number(longTaskMaxMs.toFixed(2)),
      longTaskCount: perfProbe.longTaskSupported ? perfProbe.longTasks.length : null,
      pctUnder20ms: deltas.length ? Number(((deltas.filter((d) => d <= 20).length / deltas.length) * 100).toFixed(1)) : 100,
      stalls50ms: deltas.filter((d) => d >= 50).length,
    }
  }
  const sentenceVisibleInViewport = (sentenceId) => {
    const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
    if (!stage) return { ok: false, reason: 'no-stage' }
    const article = stage.querySelector(`[data-testid="${T.readerText}"]`)
    if (!article) return { ok: false, reason: 'no-article' }
    const artStyle = getComputedStyle(article)
    if (artStyle.visibility === 'hidden' || Number.parseFloat(artStyle.opacity) <= 0.01) return { ok: false, reason: 'article-hidden' }
    const scroller = stage.querySelector(`[data-testid="${T.readerScroller}"]`)
    if (scroller && scroller.dataset.scroll === undefined) {
      const m = /matrix\([^,]+,[^,]+,[^,]+,[^,]+,\s*([^,]+),/.exec(getComputedStyle(scroller).transform)
      const tx = m ? Number.parseFloat(m[1]) : 0
      if (tx > 20) return { ok: false, reason: 'blank-shifted' }
    }
    const el = stage.querySelector(`[data-testid="${T.readerSentence}"][data-id="${CSS.escape(sentenceId)}"]`)
    if (!el) return { ok: false, reason: 'sentence-not-mounted' }
    const rects = [...el.getClientRects()].filter((r) => r.width > 1 && r.height > 1)
    if (!rects.length) return { ok: false, reason: 'sentence-empty-rects' }
    const visible = rects.some((r) => r.right > 2 && r.left < innerWidth - 2 && r.bottom > 2 && r.top < innerHeight - 2)
    if (!visible) return { ok: false, reason: 'sentence-offscreen' }
    return { ok: true, state: stage.dataset.state || '' }
  }
  const domStats = () => {
    const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
    const mem = performance.memory
    return {
      runs: stage ? stage.querySelectorAll('[data-run]').length : 0,
      sentences: stage ? stage.querySelectorAll(`[data-testid="${T.readerSentence}"]`).length : 0,
      words: stage ? stage.querySelectorAll(`[data-testid="${T.readerWord}"]`).length : 0,
      readerNodes: stage ? stage.querySelectorAll('*').length : 0,
      totalNodes: document.querySelectorAll('*').length,
      jsHeapMB: mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
    }
  }
  const buildId = () => {
    const scripts = [...document.querySelectorAll('script[src]')]
    const main = scripts.find((s) => /\/assets\/index-[^/]+\.js$/.test(s.getAttribute('src') || ''))
    return main?.getAttribute('src')?.split('/').pop() || 'unknown'
  }
  Object.assign(window, { __perf: { ids: T, probe: perfProbe, startWindow, stopWindow, sentenceVisibleInViewport, domStats, buildId } })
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

async function launchIsolated(devCfg, userDataDir, motion, origin) {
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
  await ctx.addInitScript(PROBE_SCRIPT, PROBE_IDS)
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  return { ctx, page }
}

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

async function prepareSeedProfile(devCfg, motion, mode, origin, fixture, seedDir) {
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

    if (!fixture.sampleBookId) {
      await page.evaluate(
        async ({ id, targetIds }) => {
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
              for (let d = -12; d <= 12; d++) {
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
        { id: bookId, targetIds: [targets.start, targets.mid, targets.end] },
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
      if (fixture.key === 'paired-long' || fixture.key === 'paired-short') {
        const chNum = Number.parseInt(sid.slice(1, sid.indexOf('-')), 10)
        const sNum = Number.parseInt(sid.slice(sid.indexOf('-') + 1), 10)
        const unit = fixture.key === 'paired-short' ? chNum - 1 : (chNum - 1) * 10 + Math.floor((sNum - 1) / 150)
        const posInUnit = (sNum - 1) % 150
        const query = posInUnit === 0 ? `第${unit + 1}節　雨と記憶` : `記録${unit * 149 + posInUnit}`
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
          await page.locator(`[data-testid="${ids.reader.sentence}"][data-id="${sid}"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }))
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

async function measureOpenAction(page, targetSentenceId, triggerFn, { timeoutMs = 15_000 } = {}) {
  const tStart = await page.evaluate(() => window.__perf.startWindow())
  await triggerFn()
  return page.evaluate(
    async ({ targetId, fallbackT0, timeout }) => {
      const T = window.__perf.ids
      const t0 = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
      let feedbackMs = null
      let usableMs = null
      let animEndMs = null
      let backfillEndMs = null
      let initialDom = null
      let failReason = null

      const deadline = performance.now() + timeout
      while (performance.now() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
        const now = performance.now()
        const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
        if (feedbackMs === null && stage) {
          const r = stage.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) feedbackMs = now - t0
        }
        if (usableMs === null) {
          const vis = window.__perf.sentenceVisibleInViewport(targetId)
          if (vis.ok) {
            await new Promise((r) => requestAnimationFrame(r))
            usableMs = performance.now() - t0
            initialDom = window.__perf.domStats()
          }
        }
        if (backfillEndMs === null && stage?.getAttribute('data-state') === 'ready') {
          backfillEndMs = now - t0
        }
        if (usableMs !== null) break
      }
      if (usableMs === null) {
        failReason = window.__perf.sentenceVisibleInViewport(targetId).reason || 'timeout'
      }
      const anims = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
      if (anims.length) {
        await Promise.race([Promise.allSettled(anims.map((a) => a.finished)), new Promise((r) => setTimeout(r, 1500))])
      }
      animEndMs = performance.now() - t0
      const settleEnd = performance.now() + 2500
      while (backfillEndMs === null && performance.now() < settleEnd) {
        await new Promise((r) => requestAnimationFrame(r))
        const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
        if (stage?.getAttribute('data-state') === 'ready') {
          backfillEndMs = performance.now() - t0
          break
        }
      }
      await new Promise((r) => setTimeout(r, 200))
      const win = window.__perf.stopWindow(t0)
      const finalDom = window.__perf.domStats()
      return {
        ok: failReason === null,
        failReason,
        feedbackMs: feedbackMs === null ? null : Number(feedbackMs.toFixed(1)),
        usableMs: usableMs === null ? null : Number(usableMs.toFixed(1)),
        animEndMs: animEndMs === null ? null : Number(animEndMs.toFixed(1)),
        backfillEndMs: backfillEndMs === null ? null : Number(backfillEndMs.toFixed(1)),
        longestStallMs: win.longestStallMs,
        longTaskMaxMs: win.longTaskMaxMs,
        initialDom,
        finalDom,
      }
    },
    { targetId: targetSentenceId, fallbackT0: tStart, timeout: timeoutMs },
  )
}

async function measureExitAction(page, expectedScrollTop, triggerFn) {
  const tStart = await page.evaluate(() => window.__perf.startWindow())
  await triggerFn()
  return page.evaluate(
    async ({ wantScroll, fallbackT0 }) => {
      const T = window.__perf.ids
      const t0 = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
      let feedbackMs = null
      let usableMs = null
      let animEndMs = null
      let scrollDeltaPx = null
      let failReason = null
      const deadline = performance.now() + 10_000
      while (performance.now() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
        const now = performance.now()
        const shelf = document.querySelector(`[data-testid="${T.shelfPage}"]`)
        if (shelf) {
          const r = shelf.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) {
            if (feedbackMs === null) feedbackMs = now - t0
            const cover = shelf.querySelector(`[data-testid="${T.shelfCover}"], [data-testid="${T.shelfArt}"]`)
            if (cover && cover.getBoundingClientRect().width > 0) {
              await new Promise((r) => requestAnimationFrame(r))
              usableMs = performance.now() - t0
              const scroller = shelf.closest('main') || shelf
              scrollDeltaPx = Math.abs((scroller.scrollTop ?? 0) - wantScroll)
              break
            }
          }
        }
      }
      if (usableMs === null) failReason = 'shelf-timeout'
      const anims = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
      if (anims.length) {
        await Promise.race([Promise.allSettled(anims.map((a) => a.finished)), new Promise((r) => setTimeout(r, 1500))])
      }
      animEndMs = performance.now() - t0
      await new Promise((r) => setTimeout(r, 150))
      const win = window.__perf.stopWindow(t0)
      return {
        ok: failReason === null && (scrollDeltaPx === null || scrollDeltaPx <= 4),
        failReason: failReason || (scrollDeltaPx !== null && scrollDeltaPx > 4 ? `scroll-jump-${Math.round(scrollDeltaPx)}px` : null),
        feedbackMs: feedbackMs === null ? null : Number(feedbackMs.toFixed(1)),
        usableMs: usableMs === null ? null : Number(usableMs.toFixed(1)),
        animEndMs: animEndMs === null ? null : Number(animEndMs.toFixed(1)),
        longestStallMs: win.longestStallMs,
        longTaskMaxMs: win.longTaskMaxMs,
        scrollDeltaPx: scrollDeltaPx === null ? null : Number(scrollDeltaPx.toFixed(1)),
      }
    },
    { wantScroll: expectedScrollTop, fallbackT0: tStart },
  )
}

async function runColdLaunchTrial(devCfg, motion, origin, seedDir, meta, { clearLastPage = false, waitIdleMs = 0 } = {}) {
  const trialDir = mkdtempSync(join(tmpdir(), 'yb-trial-'))
  cpSync(seedDir, trialDir, { recursive: true })
  const cacheState = meta.actualLayout === 'scroll' ? 'scroll-cold-restarted' : clearLastPage ? 'paged-cache-miss' : 'restarted-lastPage-hit'
  let ctx
  try {
    const launched = await launchIsolated(devCfg, trialDir, motion, origin)
    ctx = launched.ctx
    const page = launched.page
    if (clearLastPage) {
      await page.addInitScript(() => {
        localStorage.removeItem('yuibook.lastPages')
      })
    }
    const navStart = performance.now()
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
    const cover = page
      .getByTestId(ids.shelf.bookCover)
      .and(page.locator(`[data-id="${meta.bookId}"]`))
      .first()
    await cover.waitFor({ state: 'visible', timeout: 40_000 })
    const bootToClickableMs = Number((performance.now() - navStart).toFixed(1))
    const buildId = await page.evaluate(() => window.__perf.buildId())
    if (waitIdleMs > 0) await page.waitForTimeout(waitIdleMs)

    const openRes = await measureOpenAction(page, meta.targets.midVisible, async () => {
      await cover.click()
    })
    return { ...openRes, bootToClickableMs, buildId, cacheState }
  } catch (err) {
    return { ok: false, failReason: `launch:${err?.name || 'error'}`, cacheState }
  } finally {
    if (ctx) await ctx.close().catch(() => {})
    await new Promise((r) => setTimeout(r, 80))
    rmSafe(trialDir)
  }
}

async function runInSessionBatch(devCfg, motion, origin, seedDir, meta, trials, scenarios, only = null) {
  const trialDir = mkdtempSync(join(tmpdir(), 'yb-session-'))
  cpSync(seedDir, trialDir, { recursive: true })
  const { ctx, page } = await launchIsolated(devCfg, trialDir, motion, origin)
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
    const getShelfScroll = () =>
      page.evaluate(() => {
        const shelf = document.querySelector(`[data-testid="${window.__perf.ids.shelfPage}"]`)
        const scroller = shelf?.closest('main') || shelf
        return scroller?.scrollTop ?? 0
      })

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
            const scrollBefore = await getShelfScroll()
            const rCover = await measureOpenAction(page, meta.targets.midVisible, () => cover.click())
            if (want('reopen-cover')) push('reopen-cover', { ...rCover, cacheState: isPaged ? 'in-session-placed-hit' : 'scroll-resident', buildId })

            await wakeHeader()
            const rExit = await measureExitAction(page, scrollBefore, () => page.getByTestId(ids.reader.back).click())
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
              const s0 = await getShelfScroll()
              const rCont = await measureOpenAction(page, meta.targets.midVisible, () => readBtn.click())
              if (want('reopen-continue')) push('reopen-continue', { ...rCont, cacheState: isPaged ? 'in-session-placed-hit' : 'scroll-resident', buildId })
              const rGoBack = await measureExitAction(page, s0, () => page.goBack())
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
          const s0 = await getShelfScroll()
          await cover.click()
          await page.waitForFunction((id) => window.__perf.sentenceVisibleInViewport(id).ok, meta.targets.midVisible, { timeout: 15_000 })
          if (isPaged) {
            const beforeFolio = (await page.getByTestId(ids.reader.folio).textContent()) || ''
            const beforePage = Number.parseInt(beforeFolio, 10)
            const t0 = await page.evaluate(() => window.__perf.startWindow())
            await page.keyboard.press('ArrowRight')
            const turnRes = await page.evaluate(
              async ({ prev, fallbackT0 }) => {
                const T = window.__perf.ids
                const start = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
                const deadline = performance.now() + 6000
                let responseMs = null
                let afterPage = null
                while (performance.now() < deadline) {
                  await new Promise((r) => requestAnimationFrame(r))
                  const txt = document.querySelector(`[data-testid="${T.readerFolio}"]`)?.textContent || ''
                  const cur = Number.parseInt(txt, 10)
                  if (Number.isFinite(cur) && cur !== prev) {
                    afterPage = cur
                    responseMs = performance.now() - start
                    break
                  }
                }
                await new Promise((r) => setTimeout(r, 120))
                const win = window.__perf.stopWindow(start)
                return { ok: afterPage === prev + 1, failReason: afterPage === prev + 1 ? null : `expected-${prev + 1}-got-${afterPage}`, usableMs: responseMs === null ? null : Number(responseMs.toFixed(1)), longestStallMs: win.longestStallMs, longTaskMaxMs: win.longTaskMaxMs }
              },
              { prev: beforePage, fallbackT0: t0 },
            )
            push('input-during-open', { ...turnRes, buildId })
            await page.keyboard.press('ArrowLeft')
            await page.waitForTimeout(100)
          } else {
            await wakeHeader()
            const rQuickExit = await measureExitAction(page, s0, () => page.getByTestId(ids.reader.back).click())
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
            const beforeFolio = (await page.getByTestId(ids.reader.folio).textContent()) || ''
            const t0 = await page.evaluate(() => window.__perf.startWindow())
            await page.keyboard.press(dir)
            const res = await page.evaluate(
              async ({ prev, fallbackT0 }) => {
                const T = window.__perf.ids
                const start = window.__perf.probe.inputTs >= fallbackT0 - 50 ? window.__perf.probe.inputTs : fallbackT0
                let changedMs = null
                const deadline = performance.now() + 4000
                while (performance.now() < deadline) {
                  await new Promise((r) => requestAnimationFrame(r))
                  const txt = document.querySelector(`[data-testid="${T.readerFolio}"]`)?.textContent || ''
                  if (txt !== prev) {
                    changedMs = performance.now() - start
                    break
                  }
                }
                await new Promise((r) => setTimeout(r, 200))
                const win = window.__perf.stopWindow(start)
                return { ok: changedMs !== null, usableMs: changedMs === null ? null : Number(changedMs.toFixed(1)), longestStallMs: win.longestStallMs, pctUnder20ms: win.pctUnder20ms, stalls50ms: win.stalls50ms, longTaskMaxMs: win.longTaskMaxMs }
              },
              { prev: beforeFolio, fallbackT0: t0 },
            )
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
        const s0 = await getShelfScroll()
        const o = await measureOpenAction(page, meta.targets.midVisible, () => cover.click())
        await wakeHeader()
        const e = await measureExitAction(page, s0, () => page.getByTestId(ids.reader.back).click())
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
    let diagScroll = 0
    phases.push(
      await profilePhase('cold-launch-to-cover-open', async () => {
        await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' })
        const cover = page
          .getByTestId(ids.shelf.bookCover)
          .and(page.locator(`[data-id="${meta.bookId}"]`))
          .first()
        await cover.waitFor({ state: 'visible', timeout: 25_000 })
        await cover.scrollIntoViewIfNeeded()
        diagScroll = await page.evaluate(() => {
          const shelf = document.querySelector(`[data-testid="${window.__perf.ids.shelfPage}"]`)
          return (shelf?.closest('main') || shelf)?.scrollTop ?? 0
        })
        return measureOpenAction(page, meta.targets.midVisible, () => cover.click())
      }),
    )
    phases.push(
      await profilePhase('exit-back-to-shelf', async () => {
        return measureExitAction(page, diagScroll, () => page.getByTestId(ids.reader.back).click())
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
    await page.evaluate(() => localStorage.removeItem('yuibook.lastPages'))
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

function aggregateGroup(rows) {
  const failures = rows.filter((r) => !r.ok)
  const okRows = rows.filter((r) => r.ok)
  const out = {
    total: rows.length,
    ok: okRows.length,
    failures: failures.length,
    failureReasons: [...new Set(failures.map((f) => f.failReason).filter(Boolean))],
    cacheStates: [...new Set(rows.map((r) => r.cacheState).filter(Boolean))],
    feedbackMs: summarize(okRows.map((r) => r.feedbackMs)),
    usableMs: summarize(okRows.map((r) => r.usableMs)),
    animEndMs: summarize(okRows.map((r) => r.animEndMs)),
    backfillEndMs: summarize(okRows.map((r) => r.backfillEndMs)),
    longestStallMs: summarize(okRows.map((r) => r.longestStallMs)),
    longTaskMaxMs: summarize(okRows.map((r) => r.longTaskMaxMs)),
    bootToClickableMs: summarize(okRows.map((r) => r.bootToClickableMs)),
  }
  const under20 = okRows.map((r) => r.pctUnder20ms).filter((x) => typeof x === 'number')
  if (under20.length) {
    out.pctUnder20ms = summarize(under20)
    out.stalls50msTotal = okRows.reduce((n, r) => n + (r.stalls50ms ?? 0), 0)
  }
  const initRuns = okRows.map((r) => r.initialDom?.runs).filter((x) => typeof x === 'number')
  const finalRuns = okRows.map((r) => r.finalDom?.runs).filter((x) => typeof x === 'number')
  const finalNodes = okRows.map((r) => r.finalDom?.readerNodes).filter((x) => typeof x === 'number')
  const heap = okRows.map((r) => r.finalDom?.jsHeapMB).filter((x) => typeof x === 'number')
  if (initRuns.length) out.initialMountedRuns = summarize(initRuns)
  if (finalRuns.length) out.finalMountedRuns = summarize(finalRuns)
  if (finalNodes.length) out.finalReaderNodes = summarize(finalNodes)
  if (heap.length) out.jsHeapMB = summarize(heap)
  return out
}

async function refreshSeedForBuild(devCfg, motion, origin, srcSeedDir, meta, distDir, server) {
  const outDir = mkdtempSync(join(tmpdir(), 'yb-seed-ref-'))
  cpSync(srcSeedDir, outDir, { recursive: true })
  if (meta.actualLayout === 'scroll') return outDir
  server.setDir(distDir)
  const { ctx, page } = await launchIsolated(devCfg, outDir, motion, origin)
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

async function runSuiteForBuild(label, distDir, server, devCfg, args, seedDir, meta) {
  const buildSeed = await refreshSeedForBuild(devCfg, args.motion, server.origin, seedDir, meta, distDir, server)
  server.setDir(distDir)
  const raw = {}
  const push = (k, v) => {
    raw[k] ??= []
    raw[k].push(v)
  }

  try {
    if (args.scenarios === 'diagnose') {
      return { label, diagnose: await runDiagnose(server.origin, buildSeed, meta) }
    }

    const want = (name) => !args.only || args.only.has(name)
    const coldCount = args.trials
    if (want('cold-launch-cover-hit')) {
      process.stderr.write(`[perf:${label}] cold-launch-cover-hit x${coldCount}\n`)
      for (let i = 0; i < coldCount; i++) {
        push('cold-launch-cover-hit', await runColdLaunchTrial(devCfg, args.motion, server.origin, buildSeed, meta, { clearLastPage: false, waitIdleMs: 0 }))
      }
    }
    if (meta.actualLayout !== 'scroll') {
      if (want('cold-launch-cover-miss')) {
        process.stderr.write(`[perf:${label}] cold-launch-cover-miss x${coldCount}\n`)
        for (let i = 0; i < Math.min(coldCount, 30); i++) {
          push('cold-launch-cover-miss', await runColdLaunchTrial(devCfg, args.motion, server.origin, buildSeed, meta, { clearLastPage: true, waitIdleMs: 0 }))
        }
      }
      if (want('first-open-miss')) {
        process.stderr.write(`[perf:${label}] first-open-miss x${coldCount}\n`)
        for (let i = 0; i < Math.min(coldCount, 30); i++) {
          push('first-open-miss', await runColdLaunchTrial(devCfg, args.motion, server.origin, buildSeed, meta, { clearLastPage: true, waitIdleMs: 500 }))
        }
      }
      if (want('reopen-restarted-hit')) {
        process.stderr.write(`[perf:${label}] reopen-restarted-hit x${coldCount}\n`)
        for (let i = 0; i < Math.min(coldCount, 30); i++) {
          push('reopen-restarted-hit', await runColdLaunchTrial(devCfg, args.motion, server.origin, buildSeed, meta, { clearLastPage: false, waitIdleMs: 500 }))
        }
      }
    } else if (want('reopen-restarted-scroll-cold')) {
      process.stderr.write(`[perf:${label}] reopen-restarted-scroll-cold x${coldCount}\n`)
      for (let i = 0; i < Math.min(coldCount, 30); i++) {
        push('reopen-restarted-scroll-cold', await runColdLaunchTrial(devCfg, args.motion, server.origin, buildSeed, meta, { clearLastPage: false, waitIdleMs: 500 }))
      }
    }

    process.stderr.write(`[perf:${label}] in-session batch x${args.trials}\n`)
    const session = await runInSessionBatch(devCfg, args.motion, server.origin, buildSeed, meta, args.trials, args.scenarios, args.only)
    for (const [k, v] of Object.entries(session)) {
      raw[k] = v
    }

    const summary = {}
    for (const [k, v] of Object.entries(raw)) {
      summary[k] = Array.isArray(v) ? aggregateGroup(v) : v
    }
    return { label, buildId: raw['cold-launch-cover-hit']?.[0]?.buildId || 'unknown', summary }
  } finally {
    rmSafe(buildSeed)
  }
}

async function runAlternatingCompare(args, server, devCfg, seedDir, meta) {
  const baseSeed = await refreshSeedForBuild(devCfg, args.motion, server.origin, seedDir, meta, args.baseline, server)
  const candSeed = await refreshSeedForBuild(devCfg, args.motion, server.origin, seedDir, meta, args.dist, server)
  const builds = [
    { label: 'baseline', dist: args.baseline, seed: baseSeed, raw: {}, buildId: '' },
    { label: 'candidate', dist: args.dist, seed: candSeed, raw: {}, buildId: '' },
  ]
  const push = (b, k, row) => {
    b.raw[k] ??= []
    b.raw[k].push(row)
    if (row.buildId) b.buildId = row.buildId
  }

  try {
    const want = (name) => !args.only || args.only.has(name)
    const wantCold = want('cold-launch-cover-hit') || want('cold-launch-cover-miss') || want('first-open-miss') || want('reopen-restarted-hit') || want('reopen-restarted-scroll-cold')
    if (wantCold) {
      for (let i = 0; i < args.trials; i++) {
        process.stderr.write(`[perf:compare] cold trial ${i + 1}/${args.trials}\n`)
        const order = i % 2 === 0 ? [0, 1] : [1, 0]
        for (const idx of order) {
          const b = builds[idx]
          server.setDir(b.dist)
          if (want('cold-launch-cover-hit')) push(b, 'cold-launch-cover-hit', await runColdLaunchTrial(devCfg, args.motion, server.origin, b.seed, meta, { clearLastPage: false, waitIdleMs: 0 }))
          if (meta.actualLayout !== 'scroll') {
            if (want('cold-launch-cover-miss')) push(b, 'cold-launch-cover-miss', await runColdLaunchTrial(devCfg, args.motion, server.origin, b.seed, meta, { clearLastPage: true, waitIdleMs: 0 }))
            if (want('first-open-miss')) push(b, 'first-open-miss', await runColdLaunchTrial(devCfg, args.motion, server.origin, b.seed, meta, { clearLastPage: true, waitIdleMs: 500 }))
            if (want('reopen-restarted-hit')) push(b, 'reopen-restarted-hit', await runColdLaunchTrial(devCfg, args.motion, server.origin, b.seed, meta, { clearLastPage: false, waitIdleMs: 500 }))
          } else if (want('reopen-restarted-scroll-cold')) {
            push(b, 'reopen-restarted-scroll-cold', await runColdLaunchTrial(devCfg, args.motion, server.origin, b.seed, meta, { clearLastPage: false, waitIdleMs: 500 }))
          }
        }
      }
    }

    const chunks = Math.min(3, args.trials)
    const basePerChunk = Math.floor(args.trials / chunks)
    const remainder = args.trials % chunks
    for (let c = 0; c < chunks; c++) {
      const n = basePerChunk + (c < remainder ? 1 : 0)
      const order = c % 2 === 0 ? [0, 1] : [1, 0]
      for (const idx of order) {
        const b = builds[idx]
        process.stderr.write(`[perf:compare] session chunk ${c + 1}/${chunks} (${b.label}, n=${n})\n`)
        server.setDir(b.dist)
        const session = await runInSessionBatch(devCfg, args.motion, server.origin, b.seed, meta, n, c === chunks - 1 ? args.scenarios : 'core', args.only)
        for (const [k, v] of Object.entries(session)) {
          if (Array.isArray(v)) {
            b.raw[k] ??= []
            b.raw[k].push(...v)
          } else {
            b.raw[k] = v
          }
        }
      }
    }

    const out = {}
    for (const b of builds) {
      const summary = {}
      for (const [k, v] of Object.entries(b.raw)) summary[k] = Array.isArray(v) ? aggregateGroup(v) : v
      out[b.label] = { buildId: b.buildId, summary }
    }
    return out
  } finally {
    rmSafe(baseSeed)
    rmSafe(candSeed)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const devCfg = deviceConfig(args.device)
  const fixture = getFixtureSpec(args.book, args.privateEpub)
  const server = await startStaticServer(args.baseline || args.dist, args.port)
  const tempRoot = mkdtempSync(join(tmpdir(), 'yb-perf-seed-'))
  const seedDir = args.keepSeed || join(tempRoot, 'seed')
  const seedMetaPath = join(seedDir, 'perf-meta.json')

  try {
    let meta
    if (args.keepSeed && existsSync(seedMetaPath)) {
      meta = JSON.parse(readFileSync(seedMetaPath, 'utf8'))
    } else {
      meta = await prepareSeedProfile(devCfg, args.motion, args.mode, server.origin, fixture, seedDir)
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
      results: args.baseline ? await runAlternatingCompare(args, server, devCfg, seedDir, meta) : await runSuiteForBuild('single', args.dist, server, devCfg, args, seedDir, meta),
    }

    const json = JSON.stringify(report, null, 2)
    if (args.out) writeFileSync(args.out, json)
    console.log(json)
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
