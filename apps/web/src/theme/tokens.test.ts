import { expect, test } from 'vitest'
import { miniPlayer, miniPlayerSpace, PHONE_TABS, SAFE_BOTTOM } from './tokens.ts'

test('后台小播放条在手机、宽屏与矮屏下的占位空间严格覆盖播放条高度、底边距、间距和安全区', () => {
  const phoneNeeded = miniPlayer.phone.bottom - PHONE_TABS + miniPlayer.phone.height + miniPlayer.phone.gap
  expect(miniPlayerSpace.phone).toBe(`${phoneNeeded}px`)
  expect(phoneNeeded).toBeGreaterThanOrEqual(miniPlayer.phone.bottom - PHONE_TABS + miniPlayer.phone.height)

  const wideNeeded = miniPlayer.wide.bottom + miniPlayer.wide.height + miniPlayer.wide.gap
  expect(miniPlayerSpace.wide).toBe(`calc(${wideNeeded}px + ${SAFE_BOTTOM})`)
  expect(wideNeeded).toBeGreaterThan(miniPlayer.wide.bottom + miniPlayer.wide.height)

  const shortNeeded = miniPlayer.short.bottom + miniPlayer.short.height + miniPlayer.short.gap
  expect(miniPlayerSpace.short).toBe(`calc(${shortNeeded}px + ${SAFE_BOTTOM})`)
  expect(shortNeeded).toBeGreaterThan(miniPlayer.short.bottom + miniPlayer.short.height)
})
