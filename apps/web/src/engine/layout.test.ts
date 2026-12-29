import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { barHasRate, barMargin, canPage, chosenRatio, clampRatio, clampSplit, computeLayout, isBarFull, isSide, type LayoutInput, PAGE_MIN, PANEL_MIN, SPLIT_BAR, SPLIT_MIN, sideRatio, splitMax, splitRatio, splitTapped, UNSET } from './layout.ts'

const at = (width: number, height: number, more: Partial<LayoutInput> = {}) => computeLayout({ width, height, open: false, paged: isSide(width, height), zoom: 0, ruby: false, ratio: 0.5, ...more })

describe('哪种排法', () => {
  test('按播放条实际宽度保留跳句和设置，独立于正文行长', () => {
    expect([300, 360, 390].map((width) => barHasRate(at(width, 844)))).toEqual([false, true, true])
    const left = at(2560, 1440, { open: true })
    expect(left.width).toBe(1280)
    expect(barMargin(left)).toBeLessThanOrEqual(64)
    expect(isBarFull(left)).toBe(true)
    expect(barHasRate(at(1180, 820, { open: true, ratio: 0.7 }))).toBe(true)
  })
  test('分屏跨过导航断点时正文字号平滑，用户的八档字号优先', () => {
    for (const width of [600, 960]) {
      const base = at(width, 1100)
      expect(Math.abs(base.fontSize - at(width - 1, 1100).fontSize)).toBeLessThanOrEqual(1)
      for (let zoom = -2; zoom <= 5; zoom++) expect(at(width, 1100, { zoom }).fontSize).toBe(base.fontSize + zoom * 2)
    }
  })
  test.each([
    ['iPad 横屏', 1180, 820, true, true],
    ['iPad 竖屏', 820, 1180, false, false],
    ['手机竖着', 390, 844, false, false],
    ['手机横着', 844, 390, true, true],
    ['电脑', 1440, 900, true, true],
    ['宽屏', 2560, 1440, true, true],
    // 分屏时太窄，放不下左右两边
    ['iPad 分屏', 600, 560, false, false],
  ])('%s', (_, w, h, side, two) => {
    expect(at(w, h)).toMatchObject({ side, two })
  })
  test('横屏往下滚时只有一栏，一行不会太长', () => {
    for (const [w, h] of [
      [844, 390],
      [1180, 820],
      [1440, 900],
      [2560, 1440],
    ] as const) {
      const l = at(w, h, { paged: false })
      expect(l).toMatchObject({ side: true, paged: false, two: false, plate: w })
      expect((l.width - l.pad * 2) / l.fontSize).toBeLessThanOrEqual(42.1)
    }
  })
  test('横屏往下滚时打开解析，正文让出右边', () => {
    expect(at(1180, 820, { paged: false, open: true })).toMatchObject({ panel: 590, width: 590 })
  })
  test('宽屏往下滚：右栏拖到多宽都先用两边的留白，留白用完了一行才变窄', () => {
    const words = (l: ReturnType<typeof at>) => l.width - l.pad * 2
    const closed = at(1920, 960, { paged: false })
    expect(words(closed)).toBe(966)
    for (let panel = 344; panel <= 762; panel++) expect(words(at(1920, 960, { paged: false, open: true, ratio: panel / 1920 }))).toBe(966)
    const narrow = at(1920, 960, { paged: false, open: true, ratio: 0.45 })
    expect(words(narrow)).toBeLessThan(900)
    expect(narrow.pad).toBeGreaterThanOrEqual(96)
    // 1440 宽的窗口本来就放不下，照旧变窄；翻页的留白不变
    expect(words(at(1440, 900, { paged: false, open: true, ratio: 0.36 }))).toBeLessThan(words(at(1440, 900, { paged: false })))
    for (const width of [1440, 1920]) expect(Number.isInteger(at(width, 960, { open: true, ratio: 0.3333 }).pad)).toBe(true)
  })
  test('竖屏翻页时，字号和一行的宽度跟往下滚时一样，点开一句才不会重新换行', () => {
    for (const [w, h] of [
      [390, 844],
      [820, 1180],
    ] as const) {
      const [pages, scroll] = [at(w, h, { paged: true }), at(w, h, { paged: false })]
      expect(pages).toMatchObject({ paged: true, two: false, width: scroll.width, pad: scroll.pad, fontSize: scroll.fontSize, lineHeight: scroll.lineHeight })
    }
  })
  test('竖着又很矮的窗口放不下一页，只能往下滚', () => {
    expect(canPage(400, 420)).toBe(false)
    expect(at(400, 420, { paged: true }).paged).toBe(false)
    expect(canPage(844, 390)).toBe(true)
  })
  test('打开解析以后，两页变成一页加右边的解析', () => {
    expect(at(1180, 820, { open: true })).toMatchObject({ two: false, panel: 590, width: 590 })
  })
  test('播放条放得下循环和跟读时，声音面板就不再写一遍；打开解释、正文变窄以后又放不下了', () => {
    expect(isBarFull(at(1180, 820))).toBe(true)
    expect(isBarFull(at(1180, 820, { open: true }))).toBe(false)
    expect(isBarFull(at(820, 1180))).toBe(true)
    expect(isBarFull(at(390, 844))).toBe(false)
  })
  test('竖屏打开解析，正文宽度不变，因为解析在原句处展开', () => {
    expect(at(820, 1180, { open: true })).toMatchObject({ panel: 0, width: 820 })
  })
  test('360x800 竖屏翻页时，保持 reservePlayer 一致才能维持 578px 版心高度不重分页', () => {
    const withBar = at(360, 800, { paged: true, reservePlayer: true })
    const withoutBar = at(360, 800, { paged: true, reservePlayer: false })
    expect(withBar.height).toBe(578)
    expect(withoutBar.height).toBe(678)
    expect(at(360, 800, { paged: true, open: true, reservePlayer: true }).height).toBe(withBar.height)
  })
})

test('随便多大的屏幕、怎么拖，正文和解析都留得出能读的宽度', () => {
  fc.assert(
    fc.property(fc.integer({ min: 360, max: 3000 }), fc.integer({ min: 320, max: 2000 }), fc.boolean(), fc.boolean(), fc.integer({ min: -2, max: 5 }), fc.double({ min: 0, max: 1, noNaN: true }), (width, height, open, paged, zoom, ratio) => {
      const l = at(width, height, { open, paged, zoom, ratio })
      expect(l.fontSize).toBeGreaterThanOrEqual(15)
      expect(l.panelFont).toBeGreaterThanOrEqual(14)
      expect(l.width - l.pad * 2).toBeGreaterThanOrEqual(230)
      expect(l.height).toBeGreaterThan(150)
      expect(l.panel + l.width).toBe(width)
      if (open && isSide(width, height) && width >= PANEL_MIN + PAGE_MIN) {
        expect(l.panel).toBeGreaterThanOrEqual(PANEL_MIN)
        expect(l.width).toBeGreaterThanOrEqual(PAGE_MIN)
      }
    }),
  )
})
test('拖得太过，停在还能读的地方', () => {
  expect(clampRatio(0, 1000)).toBe(0.344)
  expect(clampRatio(1, 1000)).toBeCloseTo(0.62)
  expect(clampRatio(0.4, 1000)).toBe(0.4)
})

describe('竖屏上下分开', () => {
  test('拖到最高时，书眉、操作和两三行原文还看得见', () => {
    for (const height of [640, 800, 844, 960, 1180]) {
      const max = splitMax(height)
      expect(max).toBeGreaterThan(0.5)
      expect(height * (1 - max)).toBeGreaterThanOrEqual(SPLIT_BAR + 70 + 116 - 1)
      expect(clampSplit(1, height)).toBe(max)
      expect(clampSplit(0, height)).toBe(SPLIT_MIN)
      expect(clampSplit(0.45, height)).toBe(0.45)
    }
  })
  test('开着键盘、只剩很矮一条时，最高也不会低过最矮', () => {
    for (const height of [200, 260, 320]) expect(splitMax(height)).toBeGreaterThan(SPLIT_MIN)
  })
})

test('没有拖过时，右边一栏窄一些，大部分留给正文；拖过的照拖的来', () => {
  for (const [width, panel] of [
    [1024, 424],
    [1180, 425],
    [1440, 518],
    [2560, 560],
  ] as const)
    expect(Math.round(sideRatio(UNSET, width) * width)).toBe(panel)
  // 窗口很窄时，正文先留够
  expect(Math.round(sideRatio(UNSET, 780) * 780)).toBe(780 - PAGE_MIN)
  expect(sideRatio(0.45, 1440)).toBe(0.45)
  expect(sideRatio(0.1, 1440)).toBe(PANEL_MIN / 1440)
})
test('自己拖到正好一半，也算拖过', () => {
  expect(chosenRatio(UNSET)).not.toBe(UNSET)
  expect(Math.round(sideRatio(chosenRatio(UNSET), 1440) * 1440)).toBe(721)
  expect(chosenRatio(0.4)).toBe(0.4)
})
test('没有拖过时，手机上解释多占一些，平板上下各一半', () => {
  expect(splitRatio(UNSET, 1180)).toBe(0.5)
  expect(splitRatio(UNSET, 844)).toBe(Math.min(0.65, splitMax(844)))
  expect(splitRatio(0.4, 844)).toBe(0.4)
  expect(splitRatio(0.05, 844)).toBe(SPLIT_MIN)
})
test('点一下中间那条线：不在平时的高度就回去；已经在了，手机换成一半，平板升到最高', () => {
  for (const height of [800, 844, 1180]) {
    const usual = splitRatio(UNSET, height)
    const other = splitRatio(splitTapped(usual, height), height)
    expect(Math.abs(other - usual)).toBeGreaterThan(0.12)
    expect(other > usual).toBe(height > 1000)
    expect(splitTapped(other, height)).toBe(UNSET)
    expect(splitTapped(SPLIT_MIN, height)).toBe(UNSET)
  }
})
