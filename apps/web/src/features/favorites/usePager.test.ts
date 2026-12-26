import { describe, expect, it } from 'vitest'
import { settleDurationMs, shouldCommitSwipe, slowThreshold } from './usePager.ts'

describe('收藏分类跟手分页判定 (usePager)', () => {
  it('慢拖阈值位于 44–94 CSS px 区间（四分之一页宽）', () => {
    expect(slowThreshold(160)).toBe(44)
    expect(slowThreshold(320)).toBe(80)
    expect(slowThreshold(390)).toBe(94)
    expect(slowThreshold(430)).toBe(94)
  })

  it('慢拖超过四分之一页宽可切换，短拖回弹', () => {
    expect(shouldCommitSwipe(-95, -0.1, 390)).toBe(true)
    expect(shouldCommitSwipe(-30, -0.1, 390)).toBe(false)
    // 超过阈值但末段明显反向拖回时复位
    expect(shouldCommitSwipe(-100, 0.5, 390)).toBe(false)
  })

  it('快划超过 38px 且同向速度 > 0.55 px/ms 提前切换，反向不触发', () => {
    expect(shouldCommitSwipe(-42, -0.7, 390)).toBe(true)
    expect(shouldCommitSwipe(-42, -0.3, 390)).toBe(false)
    expect(shouldCommitSwipe(-42, 0.8, 390)).toBe(false)
    expect(shouldCommitSwipe(-20, -1.2, 390)).toBe(false)
  })

  it('收尾动画时长严格落在 140–335ms 平滑区间', () => {
    expect(settleDurationMs(390, 390, 0)).toBe(335)
    expect(settleDurationMs(0, 390, 1.5)).toBe(140)
    const mid = settleDurationMs(200, 390, 0.4)
    expect(mid).toBeGreaterThanOrEqual(140)
    expect(mid).toBeLessThanOrEqual(335)
  })
})
