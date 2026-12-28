import { describe, expect, it } from 'vitest'
import { annotationTop, type Box, CLEAR, columnsOf, type Placing, place, withRuby } from './placing.ts'

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom })
const phone = box(0, 0, 390, 844)
const base: Placing = { rects: [box(100, 300, 180, 330)], area: box(0, 64, 390, 760), screen: phone, width: 300, height: 220, least: 160 }

describe('按栏分开', () => {
  it('同一栏的几行合成一块', () => {
    expect(columnsOf([box(100, 300, 180, 330), box(20, 350, 90, 380)])).toEqual([box(20, 300, 180, 380)])
  })
  it('一行连上面的注音一起算，不把上一行的算进来', () => {
    expect(withRuby([box(100, 300, 180, 330)], [box(100, 285, 130, 297), box(100, 235, 130, 247), box(300, 285, 330, 297)])).toEqual([box(100, 285, 180, 330)])
  })
  it('接到下一栏顶上的，是另一块', () => {
    expect(columnsOf([box(300, 700, 500, 730), box(640, 90, 720, 120)])).toHaveLength(2)
  })
})

describe('放在哪里', () => {
  it('平时在字的下面，留出空', () => {
    expect(place(base)).toMatchObject({ side: 'below', top: 330 + CLEAR })
  })
  it('手指选字时，让开手柄', () => {
    expect(place({ ...base, held: { above: 0, below: 24 } })?.top).toBe(330 + 24 + CLEAR)
  })
  it('下面放不下就到上面，不盖住注音', () => {
    const rects = withRuby([box(100, 700, 180, 730)], [box(100, 685, 130, 697)])
    const to = place({ ...base, rects })
    expect(to?.side).toBe('above')
    expect((to?.top ?? 0) + base.height).toBe(685 - CLEAR)
  })
  it('上下都不够放全部，用大的那一边，并且说最高到多高', () => {
    const to = place({ ...base, height: 500, rects: [box(100, 380, 180, 410)] })
    expect(to).toMatchObject({ side: 'below', room: 760 - 6 - 410 - CLEAR })
  })
  it('正文里看不到完整的一条时，才盖住书眉或播放条', () => {
    const to = place({ ...base, area: box(0, 64, 360, 420), screen: box(0, 0, 360, 800), rects: [box(40, 200, 200, 330)], least: 190 })
    expect(to).toMatchObject({ side: 'below', top: 340 })
  })
  it('整屏都选上了，也有完整的一条', () => {
    const to = place({ ...base, rects: [box(20, 70, 370, 750)], height: 500 })
    expect(to?.room).toBe(160)
    expect(to?.top).toBeGreaterThanOrEqual(8)
    expect((to?.top ?? 0) + 160).toBeLessThanOrEqual(844 - 8)
  })
  it('意思填上以后变高，还看得到完整的一条就不换边', () => {
    const rects = [box(100, 500, 180, 530)]
    expect(place({ ...base, rects, height: 300 })?.side).toBe('above')
    expect(place({ ...base, rects, height: 300, side: 'below' })?.side).toBe('below')
  })
  it('跨两栏时放在手指那一栏旁边，也不伸出那一栏', () => {
    const rects = [box(300, 700, 500, 730), box(640, 90, 720, 120)]
    const wide = { ...base, area: box(0, 64, 1180, 800), screen: box(0, 0, 1180, 820), rects }
    expect(place({ ...wide, at: { x: 700, y: 110 }, column: box(620, 90, 1100, 760) })).toMatchObject({ side: 'below', top: 130, left: 620 })
    expect(place({ ...wide, at: { x: 320, y: 710 }, column: box(80, 90, 540, 760) })).toMatchObject({ side: 'above', left: 240 })
  })
  it('选中的字已经不在眼前，就不放', () => {
    expect(place({ ...base, rects: [box(0, -200, 100, -170)] })).toBeNull()
  })
})

it('句边译注优先下方、避开注音，首尾都不够时交给速览', () => {
  const area = { top: 64, bottom: 740 }
  expect(annotationTop({ top: 80, bottom: 150 }, area, 180)).toBe(160)
  expect(annotationTop({ top: 500, bottom: 720 }, area, 180)).toBe(310)
  expect(annotationTop({ top: 160, bottom: 660 }, area, 180)).toBeNull()
  expect(annotationTop({ top: 761, bottom: 799 }, area, 180)).toBeNull()
})
