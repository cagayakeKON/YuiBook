import { expect, type Page, test } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'

type Cases = typeof import('../../apps/web/src/testing/acceptanceBrowser.tsx')
const run = <K extends keyof Cases>(page: Page, name: K, ...args: Parameters<Cases[K]>): Promise<Awaited<ReturnType<Cases[K]>>> =>
  page.evaluate(
    async ({ url, name, args }) => {
      const cases: Cases = await import(url)
      return (cases[name] as (...a: unknown[]) => unknown)(...args)
    },
    { url: '/src/testing/acceptanceBrowser.tsx', name, args },
  ) as Promise<Awaited<ReturnType<Cases[K]>>>

test.beforeEach(async ({ page }) => {
  await page.goto('/src/testing/browser.html')
})

test('真实 Web 语音桥接在仅 error 无 start/end 时绝不进入 sounding，start 后显示五条竖线并免疫过时回调', async ({ page }) => {
  await run(page, 'mountSpeechLifecycle')
  const first = page.getByTestId(ids.favorites.itemSpeak)
  const second = page.getByTestId(ids.reader.speakWord)

  // 接受朗读但未收到 onstart：不亮五条竖线
  await first.click()
  await expect.poll(async () => (await run(page, 'speechState')).count).toBe(1)
  await expect(first).not.toHaveAttribute('data-state', 'sounding')
  await expect(first.locator('[data-sounding]')).toHaveCount(0)

  // 只收到 onerror（无 start/end）：保持不亮并清空 clip
  await run(page, 'fireSpeech', 0, 'error', 'synthesis-failed')
  await expect(first).not.toHaveAttribute('data-state')
  await expect(first.locator('[data-sounding]')).toHaveCount(0)
  expect((await run(page, 'speechState')).state).toMatchObject({ sounding: false, clip: null })

  // 第二次点击：真实 onstart 后才亮起 5 条竖线，随后被另一个词覆盖
  await first.click()
  await expect.poll(async () => (await run(page, 'speechState')).count).toBe(2)
  await expect(first).not.toHaveAttribute('data-state', 'sounding')
  await run(page, 'fireSpeech', 1, 'start')
  await expect(first).toHaveAttribute('data-state', 'sounding')
  await expect(first.locator('[data-sounding] rect')).toHaveCount(5)

  await second.click()
  await expect.poll(async () => (await run(page, 'speechState')).count).toBe(3)
  await expect(first).not.toHaveAttribute('data-state')
  await expect(second).not.toHaveAttribute('data-state', 'sounding')
  // 旧 utterance 晚到的回调不影响新词
  await run(page, 'fireSpeech', 1, 'end')
  await run(page, 'fireSpeech', 1, 'error', 'canceled')
  await run(page, 'fireSpeech', 2, 'start')
  await expect(second).toHaveAttribute('data-state', 'sounding')
  await run(page, 'fireSpeech', 2, 'end')
  await expect(second).not.toHaveAttribute('data-state')
})

test('后台播放关闭时 MiniPlayer 绝不渲染，且不能在阅读外启动书本播放', async ({ page }) => {
  await run(page, 'mountBackgroundGuard')
  await run(page, 'probeMiniPlayerWhileOff')
  await expect(page.getByTestId(ids.player.mini)).toHaveCount(0)
  await run(page, 'simulateRouteLeave', undefined)
  await expect(page.getByTestId(ids.player.mini)).toHaveCount(0)
  expect((await run(page, 'speechState')).count).toBe(0)
})
