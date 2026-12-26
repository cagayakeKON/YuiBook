/**
 * 电脑宽屏往下滚的两组测速，由 scripts/perf.mjs 调用：
 * - scroll-boundary 同样的速度和距离先在一份正文里滚、再跨过两份的交界，然后连续往下、马上反向、停下就点句子；
 * - direct-explain  轻点直接看详解：第一次展开、换到看得见的另一句、关闭、再打开。
 *
 * 滚轮事件照钟点一下一下发给浏览器，不等页面画完一帧。每一组都新开浏览器、用一份新的资料。
 * 找不到要点的那一句、跨过的份数不够，都报失败，不换成别的句子。报告里只有编号和数字，没有正文。
 */
import { ids } from '../apps/web/src/testids.ts'

/** 滚轮：每 16 毫秒一下，一下 32 像素，每秒 2,000 像素 */
const EVERY = 16
const NOTCH = 32
/** 对照的一小段 */
const SHORT = 16
/** 连续往下、往回 */
const DOWN = 340
const UP = 80
/** 连续往下至少要跨过这么多份 */
const BOUNDARIES = 5

export const DESKTOP = new Set(['scroll-boundary', 'direct-explain'])

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function wheel(cdp, x, y, plan) {
  const sent = []
  const start = performance.now()
  let n = 0
  for (const { by, times } of plan)
    for (let i = 0; i < times; i++) {
      const due = start + n++ * EVERY
      for (let left = due - performance.now(); left > 0; left = due - performance.now()) await (left > 18 ? pause(1) : new Promise((r) => setImmediate(r)))
      sent.push(cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: by, pointerType: 'mouse' }))
    }
  await Promise.all(sent)
}

/** 把一句放到画面中间。没有画出来的，按正文块一段一段滚过去；滚不到就是失败 */
export async function bringTo(page, sid) {
  const found = await page.evaluate(async (id) => {
    const T = window.__perf.ids
    const scroller = document.querySelector(`[data-testid="${T.readerScroller}"]`)
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const find = () => scroller.querySelector(`[data-testid="${T.readerSentence}"][data-id="${CSS.escape(id)}"]`)
    const [chapter, number] = [id.slice(0, id.lastIndexOf('-')), Number(id.slice(id.lastIndexOf('-') + 1))]
    for (let i = 0; i < 400 && !find(); i++) {
      const [first] = scroller.querySelectorAll(`[data-testid="${T.readerSentence}"]`)
      if (!first?.dataset.id.startsWith(`${chapter}-`)) return false
      scroller.scrollBy(0, (number < Number(first.dataset.id.slice(first.dataset.id.lastIndexOf('-') + 1)) ? -0.7 : 0.7) * innerHeight)
      await frame()
    }
    // 上面的正文补上以后位置会动，多对几次
    for (let i = 0; i < 4; i++) {
      const box = find()?.getClientRects()[0]
      if (!box) return false
      const by = box.top - innerHeight * 0.45
      if (Math.abs(by) < 1) break
      scroller.scrollBy(0, by)
      await new Promise((r) => setTimeout(r, 180))
    }
    return true
  }, sid)
  if (!found) throw new Error('target-not-found')
}

/** 这一章里挑两句：中间那一句往后第一句够长、附近没有插图的，和它后面隔一句、也够长的一句 */
export async function pickTargets(page, bookId, mid) {
  return page.evaluate(
    async ({ bookId, mid }) => {
      const db = await new Promise((res, rej) => {
        const req = indexedDB.open('yuibook-content')
        req.onsuccess = () => res(req.result)
        req.onerror = () => rej(req.error)
      })
      try {
        const chapter = mid.slice(0, mid.lastIndexOf('-'))
        const pack = await new Promise((res) => {
          const g = db.transaction('files', 'readonly').objectStore('files').get(`books/${bookId}/text/${chapter}.json`)
          g.onsuccess = () => res(g.result?.data ?? null)
          g.onerror = () => res(null)
        })
        const all = pack?.sentences ?? []
        // 前后十来句里夹着插图的不要：另一句会被挤到屏幕外面
        const blocks = pack?.blocks ?? []
        const near = (i) => {
          const [from, to] = [all[Math.max(0, i - 8)], all[Math.min(all.length - 1, i + 10)]].map((s) => blocks.findIndex((x) => x.type === 'text' && x.paragraph === s.paragraph))
          return !blocks.length || blocks.slice(from, to + 1).every((x) => x.type === 'text')
        }
        const good = (s) => s && s.text.length >= 12 && s.text.length <= 70 && s.words.length >= 4
        const a = all.findIndex((s, i) => s.id >= mid && good(s) && near(i) && all.slice(i + 2, i + 5).some(good))
        const b = a < 0 ? -1 : all.findIndex((s, i) => i > a + 1 && good(s))
        return a < 0 || b < 0 ? null : { tapA: all[a].id, tapB: all[b].id }
      } finally {
        db.close()
      }
    },
    { bookId, mid },
  )
}

const ready = (page) => page.waitForFunction((rp) => document.querySelector(`[data-testid="${rp}"]`)?.getAttribute('data-state') === 'ready', ids.reader.page, { timeout: 25_000 })

/** 进书，停在要量的那一句，选好轻点直接看详解。返回当时的排版，记进报告 */
async function enter(page, origin, meta) {
  await page.goto(`${origin}/read/${meta.bookId}`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId(ids.reader.page).waitFor({ state: 'visible', timeout: 25_000 })
  await ready(page)
  await page.getByTestId(ids.reader.scroller).evaluate((el) => el.scrollBy(0, -120))
  await page.getByTestId(ids.reader.settings).click()
  await page.getByTestId(ids.reader.settingsTab).and(page.locator('[data-id="tap"]')).click()
  await page.getByTestId(ids.reader.sentenceAction).and(page.locator('[data-id="explain"]')).click()
  await page.getByTestId(ids.reader.settingsClose).click()
  await page.getByTestId(ids.reader.settingsPanel).waitFor({ state: 'hidden' })
  await bringTo(page, meta.targets.tapA)
  // 鼠标放在正文上，和真的在读一样
  const { width, height } = page.viewportSize()
  await page.mouse.move(Math.round(width * 0.3), Math.round(height / 2))
  await pause(1200)
  await ready(page)
  const state = await look(page)
  if (state.layout !== 'scroll') throw new Error('not-scroll-mode')
  if (state.chapter !== meta.targets.tapA.slice(0, meta.targets.tapA.lastIndexOf('-'))) throw new Error('wrong-chapter')
  return state
}

/** 现在的排版：正文多宽、字多大、右栏多宽。只在计时以外读 */
const look = (page) =>
  page.evaluate(() => {
    const T = window.__perf.ids
    const stage = document.querySelector(`[data-testid="${T.readerPage}"]`)
    const article = stage.querySelector(`[data-testid="${T.readerText}"]`)
    const style = getComputedStyle(article)
    const row = [...article.querySelectorAll('[data-paragraph]')].find((e) => e.dataset.style === 'body')
    return {
      layout: stage.dataset.layout,
      chapter: article.dataset.id,
      viewport: [innerWidth, innerHeight],
      textWidth: Math.round((row ?? article).getBoundingClientRect().width),
      fontSize: Number.parseFloat(style.fontSize),
      ruby: article.dataset.ruby,
      panelWidth: Math.round(document.querySelector(`[data-testid="${T.readerAnalysis}"]`)?.getBoundingClientRect().width ?? 0),
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      runs: article.querySelectorAll('[data-run-index]').length,
      nodes: stage.querySelectorAll('*').length,
    }
  })

/** 浏览器自己记的排版、样式、脚本时间 */
async function metrics(cdp) {
  const { metrics: list } = await cdp.send('Performance.getMetrics')
  const all = Object.fromEntries(list.map((m) => [m.name, m.value]))
  return { layoutMs: all.LayoutDuration * 1000, styleMs: all.RecalcStyleDuration * 1000, scriptMs: all.ScriptDuration * 1000, layouts: all.LayoutCount }
}
const between = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, Number((b[k] - a[k]).toFixed(1))]))

/** 一句中间那个词，只占一行的。点得到才算 */
async function wordIn(page, sid) {
  const spot = await page.evaluate((id) => {
    const T = window.__perf.ids
    const el = document.querySelector(`[data-testid="${T.readerPage}"] [data-testid="${T.readerSentence}"][data-id="${CSS.escape(id)}"]`)
    const words = [...(el?.querySelectorAll(`[data-testid="${T.readerWord}"]`) ?? [])].filter((w) => w.getClientRects().length === 1)
    const word = words[words.length >> 1]
    const r = word?.getBoundingClientRect()
    if (!r || r.top < 90 || r.bottom > innerHeight - 90) return { why: `offscreen-${!!el}-${words.length}-${Math.round(r?.top ?? -1)}` }
    const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    return document.elementFromPoint(at.x, at.y)?.closest(`[data-testid="${T.readerSentence}"]`) === el ? at : { why: 'covered' }
  }, sid)
  // 只写原因和位置，不写是什么字
  if (spot.why) throw new Error(`target-not-tappable-${spot.why}`)
  return spot
}

async function tapOn(page, sid) {
  const spot = await wordIn(page, sid)
  await page.mouse.move(spot.x, spot.y)
  await pause(250)
  await page.evaluate(() => window.__perf.watch({ tap: true }))
  await page.mouse.click(spot.x, spot.y)
  await page.evaluate(() => window.__perf.watched())
  const { tap, ...rest } = await page.evaluate(() => window.__perf.stopWatch())
  return { ...tap, ...(tap?.ok && tap.targetId !== sid ? { ok: false, failReason: 'tapped-other-sentence' } : {}), mounts: rest.endRuns - rest.startRuns, peakRuns: rest.peakRuns, endRuns: rest.endRuns, peakNodes: rest.peakNodes }
}

async function closePanel(page) {
  await page.getByTestId(ids.reader.close).click()
  await page.getByTestId(ids.reader.analysis).waitFor({ state: 'detached', timeout: 5000 })
}

async function directExplain(page, meta, push) {
  const { tapA, tapB } = meta.targets
  const before = await look(page)
  const first = await tapOn(page, tapA)
  const open = await look(page)
  const shape = { textWidth: before.textWidth, openTextWidth: open.textWidth, fontSize: before.fontSize, openFontSize: open.fontSize, panelWidth: open.panelWidth }
  push('explain-first', { ...first, shape })
  push('explain-switch', { ...(await tapOn(page, tapB)), shape })
  // 关上以后，刚才点的那一句回到点开之前的高度
  const top = () => page.evaluate((id) => document.querySelector(`[data-testid="${window.__perf.ids.readerSentence}"][data-id="${CSS.escape(id)}"]`)?.getClientRects()[0]?.top ?? null, tapA)
  await closePanel(page)
  await pause(500)
  const reopened = await tapOn(page, tapA)
  push('explain-reopen', { ...reopened, shape })
  await pause(200)
  const was = await top()
  await closePanel(page)
  await pause(600)
  const now = await top()
  const closed = await look(page)
  push('explain-close', { ok: now !== null && closed.textWidth === before.textWidth, failReason: now === null ? 'target-lost' : closed.textWidth === before.textWidth ? null : 'width-not-restored', anchorShiftPx: was === null || now === null ? null : Number((now - was).toFixed(1)), endRuns: closed.runs, shape })
}

/** 让画面中间对着某一份正文里的一处，返回放好了没有 */
const aim = (page, place, far) =>
  page.evaluate(
    async ({ place, far }) => {
      const T = window.__perf.ids
      const scroller = document.querySelector(`[data-testid="${T.readerScroller}"]`)
      const middle = innerHeight / 2
      const boxes = () => [...scroller.querySelectorAll('[data-run-index]')].map((e) => ({ n: Number(e.dataset.runIndex), r: e.getBoundingClientRect() }))
      const list = boxes()
      const here = list.findIndex((b) => b.r.top <= middle && b.r.bottom > middle)
      const long = list.slice(Math.max(0, here - 1)).find((b) => b.r.height > far + 240)
      if (!long) return null
      const spot = () => {
        const b = boxes().find((x) => x.n === long.n)
        return b && (place === 'inside' ? b.r.top + 110 : b.r.bottom - far / 2)
      }
      for (let i = 0; i < 3; i++) {
        const at = spot()
        if (at === undefined) return null
        scroller.scrollBy(0, at - middle)
        await new Promise((r) => setTimeout(r, 260))
      }
      return long.n
    },
    { place, far },
  )

async function scrollBoundary(page, cdp, meta, push) {
  const { width, height } = page.viewportSize()
  const [x, y] = [Math.round(width * 0.3), Math.round(height / 2)]
  const top = () => page.getByTestId(ids.reader.scroller).evaluate((el) => el.scrollTop)
  const run = async (plan, options = {}) => {
    const [from, m0] = [await top(), await metrics(cdp)]
    await page.evaluate((o) => window.__perf.watch(o), options)
    await wheel(cdp, x, y, plan)
    if (options.tap) {
      // 停下马上点。只等滚轮的最后一下真的滚到，不然那一格会算成点了以后正文自己跳
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      await page.mouse.click(x, y)
      await page.evaluate(() => window.__perf.watched())
    } else await pause(200)
    const seen = await page.evaluate(() => window.__perf.stopWatch())
    return { ...seen, cost: between(m0, await metrics(cdp)), px: Math.round((await top()) - from) }
  }
  for (let i = 0; i < 2; i++)
    for (const place of ['inside', 'across']) {
      await bringTo(page, meta.targets.tapA)
      const aimed = await aim(page, place, SHORT * NOTCH)
      await pause(700)
      if (aimed === null) {
        push(place === 'inside' ? 'scroll-inside' : 'scroll-across', { ok: false, failReason: 'no-long-block' })
        continue
      }
      const { legs, cost, px, ...rest } = await run([{ by: NOTCH, times: SHORT }])
      const [leg] = legs
      const wanted = place === 'inside' ? leg?.boundaries === 0 : leg?.boundaries >= 1
      push(place === 'inside' ? 'scroll-inside' : 'scroll-across', { ok: !!leg && wanted, failReason: !leg ? 'no-wheel' : wanted ? null : 'wrong-place', ...leg, ...cost, px, peakRuns: rest.peakRuns, peakNodes: rest.peakNodes })
    }
  await bringTo(page, meta.targets.tapA)
  await pause(1500)
  const { legs, tap, cost, px, ...rest } = await run(
    [
      { by: NOTCH, times: DOWN },
      { by: -NOTCH, times: UP },
    ],
    { tap: true },
  )
  const [down, back] = legs
  const far = (down?.runsCrossed ?? 0) >= BOUNDARIES
  const shared = { peakRuns: rest.peakRuns, peakNodes: rest.peakNodes, peakHeapMB: rest.peakHeapMB }
  push('scroll-down', { ok: far, failReason: far ? null : `crossed-${down?.runsCrossed ?? 0}`, ...down, ...cost, px, ...shared })
  push('scroll-back', { ok: !!back, failReason: back ? null : 'no-wheel', ...back, ...shared })
  push('tap-after-scroll', { ...tap, endRuns: rest.endRuns })
  if (tap?.ok) await closePanel(page)
  await pause(2600)
  const still = await look(page)
  push('scroll-settled', { ok: true, endRuns: still.runs, endNodes: still.nodes })
}

/** 另跑一遍，不计时：来回三轮，每一帧都看占位的空白有没有露出来，停下以后有没有收回去 */
async function scrollAudit(page, meta, cdp, push) {
  const { width, height } = page.viewportSize()
  const [x, y] = [Math.round(width * 0.3), Math.round(height / 2)]
  await bringTo(page, meta.targets.tapA)
  await pause(1200)
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.__perf.watch({ audit: true }))
    await wheel(cdp, x, y, [
      { by: NOTCH, times: 150 },
      { by: -NOTCH, times: 60 },
      { by: NOTCH, times: 60 },
    ])
    await pause(250)
    const seen = await page.evaluate(() => window.__perf.stopWatch())
    await pause(2600)
    const still = await look(page)
    const order = await page.evaluate(() => {
      const n = [...document.querySelectorAll('article > [data-run-index]')].map((e) => Number(e.dataset.runIndex))
      return n.every((v, k) => !k || v > n[k - 1])
    })
    push('scroll-audit', {
      ok: order && seen.blankFrames === 0,
      failReason: !order ? 'runs-out-of-order' : seen.blankFrames ? 'blank-seen' : null,
      blankFrames: seen.blankFrames,
      remounts: seen.legs.slice(1).reduce((n, l) => n + l.remounts, 0),
      peakRuns: seen.peakRuns,
      peakNodes: seen.peakNodes,
      endRuns: still.runs,
      endNodes: still.nodes,
      peakHeapMB: seen.peakHeapMB,
    })
  }
}

/** 另录一遍轨迹，不计时：浏览器真的画了几帧、丢了几帧，长任务里排版、样式、脚本各占多少。只留数字，不留轨迹 */
async function recordTrace(page, cdp, work) {
  const events = []
  const collect = ({ value }) => events.push(...value)
  cdp.on('Tracing.dataCollected', collect)
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame'] } })
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 })
  await cdp.send('Profiler.start')
  await page.evaluate(() => performance.mark('yb-trace'))
  await work()
  const { profile } = await cdp.send('Profiler.stop')
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', collect)
  return digest(events, profile)
}
const KINDS = {
  Layout: 'layout',
  UpdateLayoutTree: 'style',
  RecalculateStyles: 'style',
  Paint: 'paint',
  PrePaint: 'paint',
  Layerize: 'paint',
  Commit: 'paint',
  HitTest: 'hit',
  FunctionCall: 'script',
  EventDispatch: 'script',
  FireAnimationFrame: 'script',
  TimerFire: 'script',
  RunMicrotasks: 'script',
  MinorGC: 'gc',
  MajorGC: 'gc',
  'V8.GCScavenger': 'gc',
}
function digest(events, profile) {
  // 主线程：点击和滚动的处理都在这一条上
  const main = events.find((e) => e.name === 'FunctionCall' && e.args?.data?.url?.includes('/assets/')) ?? events.find((e) => e.name === 'UpdateLayoutTree')
  const mine = events.filter((e) => e.ph === 'X' && e.pid === main?.pid && e.tid === main?.tid).sort((a, b) => a.ts - b.ts || b.dur - a.dur)
  const total = {}
  const tasks = []
  const stack = []
  for (const e of mine) {
    while (stack.length && stack.at(-1).end <= e.ts) stack.pop()
    if (e.name === 'RunTask') tasks.push({ ms: e.dur / 1000, parts: {} })
    const kind = KINDS[e.name]
    if (!kind) continue
    const ms = e.dur / 1000
    // 套在里面的从外面那一层扣掉，各算各的
    const add = (k, v) => {
      total[k] = (total[k] ?? 0) + v
      const task = tasks.at(-1)
      if (task) task.parts[k] = (task.parts[k] ?? 0) + v
    }
    add(kind, ms)
    const outer = stack.at(-1)
    if (outer) add(outer.kind, -ms)
    stack.push({ end: e.ts + e.dur, kind })
  }
  const tidy = (o) =>
    Object.fromEntries(
      Object.entries(o)
        .map(([k, v]) => [k, Number(v.toFixed(1))])
        .filter(([, v]) => v >= 0.1),
    )
  const count = (name) => events.filter((e) => e.name === name).length
  const self = new Map()
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
  profile.samples.forEach((id, i) => {
    const { functionName: fn, url, lineNumber } = nodes.get(id)?.callFrame ?? {}
    const name = `${fn || '(anon)'}@${(url ?? '').split('/').pop()}:${lineNumber}`
    self.set(name, (self.get(name) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000)
  })
  const top = [...self]
    .filter(([n]) => !/^\((idle|program|root)\)/.test(n))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([n, ms]) => `${ms.toFixed(1)} ${n}`)
  return {
    drawnFrames: count('DrawFrame'),
    droppedFrames: count('DroppedFrame'),
    total: tidy(total),
    layouts: mine.filter((e) => e.name === 'Layout').length,
    longTasks: tasks
      .filter((t) => t.ms > 25)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 10)
      .map((t) => ({ ms: Number(t.ms.toFixed(1)), ...tidy(t.parts) })),
    top,
  }
}
async function traceAll(page, meta, cdp, push) {
  const { width, height } = page.viewportSize()
  const [x, y] = [Math.round(width * 0.3), Math.round(height / 2)]
  const scrolled = await recordTrace(page, cdp, async () => {
    await wheel(cdp, x, y, [
      { by: NOTCH, times: DOWN },
      { by: -NOTCH, times: UP },
    ])
    await pause(150)
  })
  push('trace-scroll', { ok: true, trace: scrolled })
  await pause(1500)
  await bringTo(page, meta.targets.tapA)
  await pause(1500)
  const tapped = async (sid) => {
    const spot = await wordIn(page, sid)
    await page.mouse.move(spot.x, spot.y)
    await pause(200)
    return recordTrace(page, cdp, async () => {
      await page.mouse.click(spot.x, spot.y)
      await pause(700)
    })
  }
  push('trace-explain-first', { ok: true, trace: await tapped(meta.targets.tapA) })
  push('trace-explain-switch', { ok: true, trace: await tapped(meta.targets.tapB) })
}

/** 一组：新开的浏览器里从头做一遍。返回 [场景, 一行数据] */
export async function runDesktopTrial(ctx, page, origin, meta, name, { audit = false, trace = false } = {}) {
  const rows = []
  const push = (scenario, row) => rows.push([scenario, row])
  try {
    if (!meta.targets.tapA) throw new Error('no-tap-targets')
    const cdp = await ctx.newCDPSession(page)
    const state = await enter(page, origin, meta)
    const buildId = await page.evaluate(() => window.__perf.buildId())
    await cdp.send('Performance.enable')
    if (trace) await traceAll(page, meta, cdp, push)
    else if (audit) await scrollAudit(page, meta, cdp, push)
    else if (name === 'direct-explain') await directExplain(page, meta, push)
    else await scrollBoundary(page, cdp, meta, push)
    return rows.map(([scenario, row]) => [scenario, { ...row, buildId, state }])
  } catch (error) {
    // 名字够用了：出错的那一句可能带着页面上的字
    push(name, { ok: false, failReason: /^[\w-]+$/.test(error?.message ?? '') ? error.message : `error:${error?.name ?? 'unknown'}` })
    if (process.env.YUIBOOK_PERF_DEBUG) console.error(error)
    return rows
  }
}

const SHOWN = [
  ['pctUnder20ms', '≤20ms %'],
  ['longestStallMs', 'worst frame'],
  ['stalls50ms', '≥50ms'],
  ['runsCrossed', 'blocks'],
  ['px', 'px'],
  ['mounts', 'mounts'],
  ['remounts', 'remounts'],
  ['unmounts', 'unmounts'],
  ['layoutMs', 'layout'],
  ['styleMs', 'style'],
  ['scriptMs', 'script'],
  ['queueMs', 'queue'],
  ['nextPaintMs', 'next paint'],
  ['highlightMs', 'highlight'],
  ['panelDomMs', 'panel in DOM'],
  ['panelMs', 'panel'],
  ['explainMs', 'explain'],
  ['stableMs', 'stable'],
  ['anchorShiftPx', 'anchor px'],
  ['anchorWorstPx', 'anchor worst px'],
  ['peakRuns', 'peak blocks'],
  ['endRuns', 'end blocks'],
  ['peakNodes', 'peak nodes'],
  ['blankFrames', 'blank frames'],
]
const SCENARIOS = ['scroll-inside', 'scroll-across', 'scroll-down', 'scroll-back', 'tap-after-scroll', 'scroll-settled', 'scroll-audit', 'explain-first', 'explain-switch', 'explain-reopen', 'explain-close', 'scroll-boundary', 'direct-explain']
export const DESKTOP_FIELDS = [...SHOWN.map(([key]) => key), 'markMs', 'handlerMs', 'medianFrameMs', 'mountBatches', 'layouts', 'endNodes', 'lostFrames']

const middle = (list) => {
  const v = list.toSorted((a, b) => a - b)
  return v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2
}
/** 逐次写出来，后面是中位数和最差值；有两个版本时再写差多少 */
export function desktopTable(results) {
  const labels = Object.keys(results)
  const lines = []
  for (const name of SCENARIOS) {
    const rows = labels.map((l) => results[l].raw?.[name] ?? [])
    if (!rows.some((r) => r.length)) continue
    lines.push(`\n${name}   ${labels.map((l, i) => `${l} ${rows[i].filter((r) => r.ok).length}/${rows[i].length}`).join('   ')}`)
    rows.forEach((list, i) => {
      const bad = list.filter((r) => !r.ok).map((r) => r.failReason)
      if (bad.length) lines.push(`  ${labels[i]} FAIL ${bad.join(', ')}`)
    })
    for (const [key, title] of SHOWN) {
      const values = rows.map((list) => list.filter((r) => r.ok && typeof r[key] === 'number').map((r) => (key.startsWith('anchor') ? Math.abs(r[key]) : r[key])))
      if (!values.some((v) => v.length)) continue
      const worst = (v) => (key === 'pctUnder20ms' ? Math.min(...v) : Math.max(...v))
      const cells = values.map((v, i) => (v.length ? `${labels[i]} [${v.join(' ')}] median ${Number(middle(v).toFixed(1))} worst ${worst(v)}` : `${labels[i]} -`))
      const [a, b] = values
      const change = labels.length === 2 && a.length && b.length ? `   Δ ${Number((middle(b) - middle(a)).toFixed(1))}${middle(a) ? ` (${Math.round(((middle(b) - middle(a)) / Math.abs(middle(a))) * 100)}%)` : ''}` : ''
      lines.push(`  ${title.padEnd(16)} ${cells.join('   ')}${change}`)
    }
  }
  for (const l of labels)
    for (const [name, rows] of Object.entries(results[l].raw ?? {}))
      for (const { trace } of rows)
        if (trace) lines.push(`\n${name}   ${l}   drawn ${trace.drawnFrames} dropped ${trace.droppedFrames} layouts ${trace.layouts} ${JSON.stringify(trace.total)}`, ...trace.longTasks.map((t) => `  ${JSON.stringify(t)}`), ...(process.env.YUIBOOK_PERF_DEBUG ? trace.top.map((t) => `    ${t}`) : []))
  return lines.join('\n')
}
