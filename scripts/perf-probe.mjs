/**
 * 测速用的页面探针，由 scripts/perf.mjs 注入。只看不改：各个版本用同一份，应用不知道它在。
 *
 * 一次操作拆成几个时刻，都从输入事件的时间戳算起：
 * - feedbackMs    第一帧看得出反应（换了画面，或者过场已经动了）。碰巧还在放的别的动画不算
 * - textMs        要去的那一句在正确的位置上，画完了一帧
 * - clearMs       要去的那一句（回书架时是书架）在过场里已经显出一半，看得清了
 * - interactiveMs 那一句点得到。过场盖着画面时点不到，照实算进去
 * - animEndMs     过场放完
 * - backfillEndMs 后台补排结束（data-state 变成 ready）
 * 停顿是相邻两帧隔了多久，过场里的和过场以后的分开报。
 *
 * phases 把同一次操作再拆细，用来找时间花在哪里（都从输入算起，没有发生的是 null）：
 * - navMs       网址换了
 * - snapStartMs、snapDoneMs  浏览器自带的过场（View Transitions）开始拍旧画面、拍完
 * - commitMs    新画面的元素放进了页面（React 提交完，还没有排版）
 * - frameMs     提交以后的第一帧：和 commitMs 的差是样式、排版和布局副作用
 * - snapReadyMs、snapEndMs   自带的过场可以动了、放完了
 * - moveMs      第一帧有动画在动
 * - gaps        50 毫秒以上的每一次停顿：从哪里开始、多久
 * 帧是 requestAnimationFrame 的回调，是主线程的情况，不等于屏幕上真的停了：
 * 合成线程上的动画在主线程忙的时候照样动，拍旧画面时又反过来，回调停了屏幕也停。
 */
import { ids } from '../apps/web/src/testids.ts'

export const PROBE_IDS = {
  readerPage: ids.reader.page,
  readerText: ids.reader.text,
  readerScroller: ids.reader.scroller,
  readerSentence: ids.reader.sentence,
  readerWord: ids.reader.word,
  readerActions: ids.reader.actions,
  readerAnalysis: ids.reader.analysis,
  readerTranslation: ids.reader.translation,
  readerWordItem: ids.reader.wordItem,
  readerParticle: ids.reader.particle,
  shelfPage: ids.shelf.page,
  shelfCover: ids.shelf.bookCover,
  shelfArt: ids.shelf.art,
}

/** 在页面里运行，不能用外面的变量 */
export const PROBE_SCRIPT = (T) => {
  // 合上以后等着拆的书、藏着的书架不算
  const by = (id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].find((el) => !el.closest('[data-closed], [data-away]'))
  const round = (n) => (typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(1)) : null)
  const probe = { inputTs: 0, inputType: '', active: false, rafTimes: [], rafId: 0, longTasks: [], longTaskSupported: false }
  const captureInput = (e) => {
    const now = performance.now()
    probe.inputTs = typeof e.timeStamp === 'number' && e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 5000 ? e.timeStamp : now
    probe.inputType = e.type
  }
  /** 点进书以前书架滚到了哪里，回来以后要一样 */
  const shelfTop = () => {
    const shelf = by(T.shelfPage)
    return shown(shelf) ? ((shelf.closest('main') ?? shelf).scrollTop ?? 0) : null
  }
  let leftAt = 0
  /** 点进书以前，眼前那张封面（或者摊开的书）在哪里。回来以后要在同一个地方 */
  let anchor = null
  const coverAt = (key) => {
    const el = key && [...document.querySelectorAll(`[data-testid="${key.id}"]`)].find((e) => (key.book === undefined || e.dataset.id === key.book) && e.getClientRects().length)
    return el ? el.getBoundingClientRect().top : null
  }
  window.addEventListener(
    'pointerdown',
    () => {
      const top = shelfTop()
      if (top === null) return
      leftAt = top
      const shelf = by(T.shelfPage)
      const seen = [...shelf.querySelectorAll(`[data-testid="${T.shelfCover}"], [data-testid="${T.shelfArt}"]`)].find((e) => {
        const r = e.getBoundingClientRect()
        return r.width > 0 && r.bottom > 0 && r.top < innerHeight
      })
      const key = seen && { id: seen.dataset.testid, book: seen.dataset.id }
      anchor = key ? { key, top: coverAt(key) } : null
    },
    { capture: true, passive: true },
  )
  /** 一次操作里各个阶段的时刻，performance.now() 的原始值 */
  let phase = {}
  /** 这一次要去的画面 */
  let wanted = null
  /** 画面已经放进页面、没有藏着。只看属性，不能逼浏览器在这里排版 */
  const placed = (id) => {
    let el = by(id)
    if (!el) return false
    for (; el; el = el.parentElement) if (el.hidden || el.style.display === 'none' || el.style.visibility === 'hidden') return false
    return true
  }
  const shown = (el) => !!el && el.getClientRects().length > 0 && el.checkVisibility({ visibilityProperty: true })
  const note = (name, at = performance.now()) => {
    if (probe.active) phase[name] ??= at
  }
  const push = history.pushState
  history.pushState = function (...args) {
    note('nav')
    return push.apply(this, args)
  }
  window.addEventListener('popstate', () => note('nav'), { capture: true })
  const native = typeof document.startViewTransition === 'function' ? document.startViewTransition : null
  if (native)
    document.startViewTransition = (update) => {
      note('snapStart')
      const begin = () => {
        note('snapDone')
        return update()
      }
      const wrapped = typeof update === 'function' ? begin : update
      const it = native.call(document, wrapped)
      it.ready.then(() => note('snapReady')).catch(() => {})
      it.finished.then(() => note('snapEnd')).catch(() => {})
      return it
    }
  // 一次点按以确认的那一下为准，按下只是开始
  for (const ev of ['click', 'keydown']) window.addEventListener(ev, captureInput, { capture: true, passive: true })
  try {
    if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      probe.longTaskSupported = true
      new PerformanceObserver((list) => {
        if (probe.active) for (const entry of list.getEntries()) probe.longTasks.push({ start: entry.startTime, duration: entry.duration })
      }).observe({ type: 'longtask', buffered: false })
    }
  } catch {
    probe.longTaskSupported = false
  }

  /** 应用在测速时说出来的：走了哪条路、为了排版量了几份。旧版本不说，就看画面上出现过几份离屏测算 */
  const told = { path: null, estimate: null, measured: new Set(), mounted: new Set(), reused: new Set(), idle: 0, cost: 0, batches: 0, worst: 0 }
  window.__yuibookTrace = (name, value) => {
    if (name === 'path') told.path = value
    else if (name === 'estimate') told.estimate = value
    else if (name === 'measured') told.measured.add(value)
    else if (name === 'reused') told.reused.add(value)
    else if (name === 'idle') told.idle += value
    else if (name === 'cost') {
      told.cost += value
      told.batches++
      told.worst = Math.max(told.worst, value)
    }
  }
  const watchBlocks = () => {
    new MutationObserver((list) => {
      if (!probe.active) return
      if (phase.commit === undefined && wanted && placed(wanted)) {
        note('commit')
        requestAnimationFrame(() => note('frame'))
      }
      for (const m of list)
        for (const node of m.addedNodes) {
          if (!(node instanceof HTMLElement)) continue
          if (node.dataset.measureIndex !== undefined) told.measured.add(Number(node.dataset.measureIndex))
          else if (node.dataset.runIndex !== undefined) told.mounted.add(Number(node.dataset.runIndex))
          else if (node.childElementCount && node.querySelector('[data-run-index]')) for (const run of node.querySelectorAll('[data-run-index]')) told.mounted.add(Number(run.dataset.runIndex))
        }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'inert'] })
  }
  if (document.documentElement) watchBlocks()
  else document.addEventListener('DOMContentLoaded', watchBlocks, { once: true })

  const every = document.getElementsByTagName('*')
  const peak = { nodes: 0, heapMB: null }
  const sample = () => {
    peak.nodes = Math.max(peak.nodes, every.length)
    const mem = performance.memory
    if (mem) peak.heapMB = Math.max(peak.heapMB ?? 0, mem.usedJSHeapSize / 1048576)
  }
  const tick = (t) => {
    if (!probe.active) return
    probe.rafTimes.push(t)
    sample()
    probe.rafId = requestAnimationFrame(tick)
  }
  const startWindow = () => {
    probe.active = true
    probe.rafTimes = []
    probe.longTasks = []
    probe.inputTs = 0
    told.path = null
    told.estimate = null
    told.measured.clear()
    told.mounted.clear()
    told.reused.clear()
    Object.assign(told, { idle: 0, cost: 0, batches: 0, worst: 0 })
    phase = {}
    wanted = null
    peak.nodes = 0
    peak.heapMB = null
    cancelAnimationFrame(probe.rafId)
    probe.rafId = requestAnimationFrame(tick)
    return performance.now()
  }
  /** 从 from 到 to 之间相邻两帧的间隔。跨过边上的那一段算在后面开始的一边 */
  const gaps = (from, to) => {
    const times = probe.rafTimes.filter((t) => t >= from && t <= to)
    const out = []
    let last = from
    for (const t of times) {
      out.push(t - last)
      last = t
    }
    return out
  }
  /** 50 毫秒以上的停顿，写成 [从输入算起什么时候开始, 停了多久] */
  const holes = (t0) => {
    const times = [t0, ...probe.rafTimes.filter((t) => t >= t0)]
    return times.flatMap((t, i) => (i && t - times[i - 1] >= 50 ? [[round(times[i - 1] - t0), round(t - times[i - 1])]] : []))
  }
  const describe = (deltas) => ({
    longestStallMs: round(deltas.length ? Math.max(...deltas) : 0),
    pctUnder20ms: deltas.length ? round((deltas.filter((d) => d <= 20).length / deltas.length) * 100) : 100,
    stalls50ms: deltas.filter((d) => d >= 50).length,
    frames: deltas.length,
  })
  const halt = () => {
    probe.active = false
    cancelAnimationFrame(probe.rafId)
  }
  const longTask = () => (probe.longTaskSupported ? round(probe.longTasks.length ? Math.max(...probe.longTasks.map((x) => x.duration)) : 0) : null)
  const stopWindow = (t0) => {
    halt()
    const deltas = gaps(t0, Number.POSITIVE_INFINITY)
    return { deltas, frameCount: deltas.length, ...describe(deltas), longTaskMaxMs: longTask(), longTaskCount: probe.longTaskSupported ? probe.longTasks.length : null }
  }

  const visibleRects = (el) => [...el.getClientRects()].filter((r) => r.width > 1 && r.height > 1 && r.right > 2 && r.left < innerWidth - 2 && r.bottom > 2 && r.top < innerHeight - 2)
  const sentenceEl = (id) => by(T.readerPage)?.querySelector(`[data-testid="${T.readerSentence}"][data-id="${CSS.escape(id)}"]`)
  const sentenceVisibleInViewport = (sentenceId) => {
    const stage = by(T.readerPage)
    if (!stage) return { ok: false, reason: 'no-stage' }
    const article = stage.querySelector(`[data-testid="${T.readerText}"]`)
    if (!article) return { ok: false, reason: 'no-article' }
    const artStyle = getComputedStyle(article)
    if (artStyle.visibility === 'hidden' || Number.parseFloat(artStyle.opacity) <= 0.01) return { ok: false, reason: 'article-hidden' }
    const el = sentenceEl(sentenceId)
    if (!el) return { ok: false, reason: 'sentence-not-mounted' }
    if (getComputedStyle(el).visibility === 'hidden') return { ok: false, reason: 'sentence-hidden' }
    if (!visibleRects(el).length) return { ok: false, reason: 'sentence-offscreen' }
    return { ok: true, state: stage.dataset.state || '' }
  }
  const spotOf = (id) => {
    const el = sentenceEl(id)
    const r = el && visibleRects(el)[0]
    return r ? { x: r.left, y: r.top } : null
  }
  /** 真的点得到：过场盖着、被别的东西挡着都不算 */
  const reachable = (id) => {
    const el = sentenceEl(id)
    return !!el && visibleRects(el).some((r) => document.elementFromPoint(Math.min(innerWidth - 3, r.left + Math.min(r.width / 2, 40)), r.top + r.height / 2)?.closest(`[data-testid="${T.readerSentence}"]`) === el)
  }
  const domStats = () => {
    const stage = by(T.readerPage)
    const mem = performance.memory
    return {
      runs: stage ? stage.querySelectorAll('[data-run]').length : 0,
      sentences: stage ? stage.querySelectorAll(`[data-testid="${T.readerSentence}"]`).length : 0,
      words: stage ? stage.querySelectorAll(`[data-testid="${T.readerWord}"]`).length : 0,
      readerNodes: stage ? stage.querySelectorAll('*').length : 0,
      totalNodes: every.length,
      jsHeapMB: mem ? round(mem.usedJSHeapSize / 1048576) : null,
    }
  }
  const buildId = () => {
    const main = [...document.querySelectorAll('script[src]')].find((s) => /\/assets\/index-[^/]+\.js$/.test(s.getAttribute('src') || ''))
    return main?.getAttribute('src')?.split('/').pop() || 'unknown'
  }
  const moving = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)

  /** 应用自己的过场用一张底盖上旧画面，盖了几成 */
  const sheetNow = () => {
    const sheet = document.querySelector('[data-passage-sheet][data-passing]')
    return sheet ? Number(getComputedStyle(sheet).opacity) : 0
  }
  /** 进出书的过场已经画出过不一样的一帧：浏览器自带的，或者应用自己的（passage.ts） */
  const passing = () =>
    sheetNow() >= 0.1 ||
    document.getAnimations().some((a) => {
      const e = a.effect
      return a.playState === 'running' && a.startTime !== null && a.currentTime > 0 && (e?.pseudoElement?.startsWith('::view-transition') || e?.target?.closest?.('[data-passage-sheet], [data-passage-ghost]'))
    })
  /** 过场里这样东西显出了几成 */
  const clearness = (el) => {
    let by = 1
    for (let at = el; at; at = at.parentElement) by *= Number(getComputedStyle(at).opacity)
    // 应用自己的过场：上面还盖着一张底
    const sheet = document.querySelector('[data-passage-sheet]')
    if (sheet && getComputedStyle(sheet).display !== 'none') by *= sheet.dataset.passing === 'cover' ? 0 : 1 - Number(getComputedStyle(sheet).opacity)
    const over = getComputedStyle(document.documentElement, '::view-transition-new(root)')
    return document.getAnimations().some((a) => a.effect?.pseudoElement === '::view-transition-new(root)') ? by * Number(over.opacity) : by
  }

  /** 画面上露出来的正文，按读的顺序连起来。用来核对翻页时一个字不多、一个字不少 */
  const pageText = () => {
    const track = by(T.readerScroller)
    const out = []
    for (const word of track?.querySelectorAll(`[data-testid="${T.readerWord}"]`) ?? []) {
      const r = word.getClientRects()[0]
      if (r && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight) out.push(`${word.closest(`[data-testid="${T.readerSentence}"]`)?.dataset.id}/${word.dataset.id}`)
    }
    return out
  }

  let pending = null
  /** 输入之前就开始看。返回以后再去点，最后用 result() 取 */
  const arm = (kind, { targetId = null, timeout = 15_000, tail = 200, backgroundTimeout = 12_000 } = {}) => {
    const armed = startWindow()
    wanted = kind === 'open' ? T.readerPage : T.shelfPage
    let firstShift = null
    const shiftNow = () => {
      const now = kind === 'exit' && anchor ? coverAt(anchor.key) : null
      return now === null || anchor.top === null ? null : now - anchor.top
    }
    const seen = { feedback: null, text: null, clear: null, interactive: null, animEnd: null, backfill: null }
    let spot = null
    let initialDom = null
    let stillAt = null
    pending = new Promise((done) => {
      const finish = (failReason) => {
        const t0 = probe.inputTs >= armed - 50 && probe.inputTs > 0 ? probe.inputTs : armed
        halt()
        const animEnd = seen.animEnd ?? probe.rafTimes.at(-1) ?? t0
        const inside = gaps(t0, animEnd)
        const after = gaps(animEnd, Number.POSITIVE_INFINITY)
        const rel = (t) => (t === null ? null : round(t - t0))
        const now = targetId && spotOf(targetId)
        const shift = spot && now ? Math.hypot(now.x - spot.x, now.y - spot.y) : null
        const top = kind === 'exit' ? shelfTop() : null
        const scrollDeltaPx = top === null ? null : round(Math.abs(top - leftAt))
        const reason = failReason ?? (kind === 'exit' && scrollDeltaPx > 4 ? `scroll-jump-${Math.round(scrollDeltaPx)}px` : kind === 'open' && spot && !now ? 'target-left-screen' : shift > 2 ? `target-moved-${Math.round(shift)}px` : null)
        done({
          ok: reason === null,
          failReason: reason,
          feedbackMs: rel(seen.feedback),
          textMs: rel(seen.text),
          clearMs: rel(seen.clear),
          usableMs: rel(kind === 'exit' ? seen.interactive : seen.text),
          interactiveMs: rel(seen.interactive),
          animEndMs: rel(seen.animEnd),
          backfillEndMs: rel(seen.backfill),
          animStallMs: describe(inside).longestStallMs,
          animPctUnder20ms: describe(inside).pctUnder20ms,
          laterStallMs: describe(after).longestStallMs,
          longestStallMs: describe([...inside, ...after]).longestStallMs,
          longTaskMaxMs: longTask(),
          shiftPx: round(shift),
          scrollDeltaPx,
          anchorFirstPx: round(firstShift),
          anchorShiftPx: round(shiftNow()),
          phases: Object.fromEntries(['nav', 'snapStart', 'snapDone', 'commit', 'frame', 'snapReady', 'snapEnd', 'move'].map((k) => [`${k}Ms`, rel(phase[k] ?? null)])),
          gaps: holes(t0),
          path: told.path,
          estimate: told.estimate,
          measuredBlocks: told.measured.size,
          reusedBlocks: told.reused.size,
          // 后台排整章：等着让开用了多久、真正在量用了多久、最久的一批，分开算
          ...(told.batches ? { waitMs: round(told.idle), costMs: round(told.cost), batches: told.batches, worstBatchMs: round(told.worst) } : {}),
          mountedBlocks: told.mounted.size,
          peakNodes: peak.nodes,
          peakHeapMB: round(peak.heapMB),
          initialDom,
          finalDom: domStats(),
        })
      }
      const step = () => {
        const now = performance.now()
        const page = by(kind === 'open' ? T.readerPage : T.shelfPage)
        const box = page?.getBoundingClientRect()
        const runs = moving()
        const starts = seen.feedback === null && probe.inputTs >= armed - 50 && passing()
        if (starts) note('move', now)
        // 换了画面，或者过场已经在动：看得见反应了
        if (seen.feedback === null && probe.inputTs >= armed - 50 && ((box && box.width > 0 && box.height > 0 && shown(page)) || starts)) seen.feedback = now
        if (seen.clear === null && (kind === 'exit' ? shown(page) : seen.text !== null) && clearness(kind === 'exit' ? page : (sentenceEl(targetId) ?? page)) >= 0.5) seen.clear = now
        if (firstShift === null && kind === 'exit' && shown(page)) firstShift = shiftNow()
        if (kind === 'open') {
          if (seen.text === null && page && sentenceVisibleInViewport(targetId).ok) {
            // 这一帧刚排好，等它画完再记
            requestAnimationFrame(() => {
              seen.text ??= performance.now()
              spot = spotOf(targetId)
              initialDom = domStats()
            })
          }
          if (seen.interactive === null && seen.text !== null && reachable(targetId)) seen.interactive = now
          if (seen.backfill === null && page?.dataset.state === 'ready' && seen.text !== null) seen.backfill = now
        } else if (shown(page) && seen.interactive === null) {
          const cover = [...page.querySelectorAll(`[data-testid="${T.shelfCover}"], [data-testid="${T.shelfArt}"]`)].find((e) => visibleRects(e).length)
          const r = cover?.getBoundingClientRect()
          const at = r && `${Math.round(r.left)}/${Math.round(r.top)}/${Math.round(r.width)}`
          if (at !== stillAt) {
            stillAt = at
          } else if (at && r.width > 0) {
            const hit = document.elementFromPoint(Math.max(3, Math.min(innerWidth - 3, r.left + r.width / 2)), Math.max(3, Math.min(innerHeight - 3, r.top + r.height / 2)))
            // 位置稳住、又点得到
            if (hit && page.contains(hit)) seen.interactive = now
          }
        }
        if (seen.feedback !== null && seen.animEnd === null && now - seen.feedback > 30 && !runs && shown(page)) seen.animEnd = now
        const main = kind === 'open' ? seen.interactive !== null : seen.interactive !== null
        if (!main && now - armed > timeout) return finish(kind === 'exit' ? 'shelf-timeout' : (seen.text === null ? sentenceVisibleInViewport(targetId).reason : 'not-reachable') || 'timeout')
        const settled = main && seen.animEnd !== null && (kind === 'exit' || seen.backfill !== null)
        if (settled || (main && now - (seen.interactive ?? now) > backgroundTimeout)) {
          setTimeout(() => finish(settled || kind === 'exit' ? null : 'background-timeout'), tail)
          return
        }
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    return armed
  }
  /** 翻一页：按下以后多久画面动了，翻过去以后和刚才那一页接不接得上。没有页码也能量 */
  const armTurn = (delta, { timeout = 6000, tail = 200 } = {}) => {
    const armed = startWindow()
    const track = by(T.readerScroller)
    const [from, before] = [track?.style.transform, pageText()]
    pending = new Promise((done) => {
      const finish = (at) => {
        const t0 = probe.inputTs >= armed - 50 && probe.inputTs > 0 ? probe.inputTs : armed
        const win = stopWindow(t0)
        const after = pageText()
        const [a, b] = delta > 0 ? [before.at(-1), after[0]] : [after.at(-1), before[0]]
        // 图占满的一页没有字，不比
        const joins = !a || !b || follows(a, b)
        const reason = at === null ? 'turn-timeout' : joins ? null : `gap-${a}-${b}`
        done({ ok: reason === null, failReason: reason, usableMs: at === null ? null : round(at - t0), longestStallMs: win.longestStallMs, pctUnder20ms: win.pctUnder20ms, stalls50ms: win.stalls50ms, longTaskMaxMs: win.longTaskMaxMs, path: told.path })
      }
      const step = () => {
        const now = performance.now()
        const changed = probe.inputTs >= armed && by(T.readerScroller)?.style.transform !== from
        if (changed) return setTimeout(() => finish(now), Math.max(tail, 380))
        if (now - armed > timeout) return finish(null)
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
  }
  /** b 是不是 a 后面紧挨着的那个词：同一句的下一个，或者下一句的第一个 */
  const follows = (a, b) => {
    const [[sa, wa], [sb, wb]] = [a.split('/'), b.split('/')]
    if (sa === sb) return Number(wb) === Number(wa) + 1
    const words = sentenceEl(sa)?.querySelectorAll(`[data-testid="${T.readerWord}"]`).length
    const n = (id) => Number(id.split('-').at(-1))
    return wb === '0' && (words === undefined || words === Number(wa) + 1) && n(sb) === n(sa) + 1
  }
  /** 浏览器自己的后退没有输入事件，就从叫它的这一刻算起 */
  const goBack = () => {
    probe.inputTs = performance.now()
    history.back()
  }
  Object.assign(window, { __perf: { ids: T, probe, startWindow, stopWindow, sentenceVisibleInViewport, reachable, pageText, domStats, buildId, arm, armTurn, goBack, result: () => pending } })
}
