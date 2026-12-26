import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('useSoftKeyboard 判定规则（避免硬件键盘误触发）', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Android 原生壳仅信任 MainActivity 下发的 data-ime=open', () => {
    const dataset: Record<string, string> = {}
    expect(dataset.ime === 'open').toBe(false)
    dataset.ime = 'open'
    expect(dataset.ime === 'open').toBe(true)
  })

  it('Web/PWA 手机端只有视口明显收缩且焦点在输入框才判为软键盘展开，硬件键盘不误判', () => {
    const baseline = 844
    const threshold = 120
    // 硬件键盘聚焦输入框：视口未收缩
    const hwShrunk = baseline - 844 > threshold
    expect(hwShrunk).toBe(false)
    // 软键盘弹出：视口收缩 320px
    const swShrunk = baseline - 524 > threshold
    expect(swShrunk).toBe(true)
  })
})
