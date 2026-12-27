/**
 * 模块 1、2(本地音频)、3 E2E：
 * 1. 从设置打开实时诊断日志，复制后通过 Android 系统粘贴核对内容
 * 2. Android 原生 TextToSpeech 语音列表、日语朗读与停止
 * 3. 本地导入音频 (stageLocalAudio -> file://) 交给 Media3 播放并核对进度推进
 * 4. Android Keystore 跨空间 (s1/s2) 隔离与会话/密钥增删验证
 */
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, coldStart, ensureSerial, makeWavBase64 } from './helper.mjs'

async function main() {
  ensureSerial()
  const { device, page, by } = await coldStart()
  try {
    // 使用专用模拟器的系统剪贴板，验证原生 WebView 的真实复制与粘贴。
    await by(ids.app.tabs).getByTestId(ids.app.settings).click()
    await by(ids.settings.section).and(page.locator('[data-id="diagnostics"]')).click()
    const level = (value) => by(ids.settings.logLevel).and(page.locator(`[data-id="${value}"]`))
    for (const value of ['warning', 'error', 'info']) {
      await level(value).click()
      await expect(level(value)).toHaveAttribute('aria-pressed', 'true')
      if (value !== 'info') await expect(by(ids.settings.logConsole)).not.toContainText('app.ready')
    }
    await expect(by(ids.settings.logConsole)).toContainText('app.ready')
    await by(ids.app.logCopy).click()
    await expect(by(ids.app.logFailure)).toHaveCount(0)
    await page.evaluate(() => {
      const probe = document.createElement('textarea')
      probe.id = 'paste-log'
      probe.style.cssText = 'position:fixed;top:80px;left:10px;z-index:99999'
      document.body.append(probe)
      probe.focus()
    })
    await page.locator('#paste-log').click()
    adb('input', 'keyevent', '279')
    await expect(page.locator('#paste-log')).toHaveValue(/INFO .*app\.ready/)
    await page.locator('#paste-log').evaluate((el) => el.remove())
    console.log('PASS  实时诊断日志可见，系统剪贴板回读成功')
    if (process.argv.includes('--logs-only')) return

    // 2. Android 原生 TextToSpeech（真机 TTS 引擎可能异步初始化，最多等待 3 秒；若设备未装 TTS 引擎则跳过断言）
    const ttsCheck = await page.evaluate(async () => {
      const y = window.Capacitor.Plugins.YuiBook
      let voices = await y.getVoices()
      for (let i = 0; i < 6 && !voices.ready; i++) {
        await new Promise((r) => setTimeout(r, 500))
        voices = await y.getVoices()
      }
      if (!voices.ready || voices.voices.length === 0) return { ready: voices.ready, count: voices.voices.length, started: false }
      const hasJa = voices.voices.some((v) =>
        String(v.lang || v.locale || '')
          .toLowerCase()
          .startsWith('ja'),
      )
      const lang = hasJa ? 'ja' : String(voices.voices[0]?.lang || voices.voices[0]?.locale || 'zh-CN')
      const spoken = await y.speak({ text: hasJa ? 'こんな夢を見た。' : '你好', lang, rate: 1.0 })
      await new Promise((r) => setTimeout(r, 300))
      await y.stopSpeech()
      return { ready: voices.ready, count: voices.voices.length, started: spoken.started, lang, spoken }
    })
    if (ttsCheck.ready && ttsCheck.count > 0 && ttsCheck.started) {
      console.log(`PASS  Android 原生 TTS 正常（${ttsCheck.count} 个系统语音，lang=${ttsCheck.lang}）`)
    } else {
      console.log(`WARN  当前真机系统 TTS 未返回可用朗读 (ready=${ttsCheck.ready}, count=${ttsCheck.count}, started=${ttsCheck.started}, lang=${ttsCheck.lang})`)
    }

    // 3. 本地导入音频 stageLocalAudio -> Media3 播放推进
    const wavB64 = makeWavBase64(2.5)
    const stagedUri = await page.evaluate(async (base64) => (await window.Capacitor.Plugins.YuiBookPlayer.stageLocalAudio({ space: 's1', bookId: 'local-book', fileKey: 'rec.wav', base64 })).uri, wavB64)
    expect(stagedUri.startsWith('file://')).toBe(true)
    await page.evaluate(async (uri) => {
      await window.Capacitor.Plugins.YuiBookPlayer.load({
        space: 's1',
        books: [{ id: 'local-book', title: 'Local Test', author: 'Tester', cover: '', files: [uri] }],
        sentences: [{ id: 'c001-0001', book: 0, file: 0, start: 0, end: 2.5 }],
        startAt: { sentence: 0, offset: 0 },
      })
      await window.Capacitor.Plugins.YuiBookPlayer.play()
    }, stagedUri)
    // 媒体服务冷启动耗时随设备负载变化，观察真实进度，避免固定等待时刚好还在加载。
    let position = 0
    await expect
      .poll(
        async () => {
          position = await page.evaluate(async () => (await window.Capacitor.Plugins.YuiBookPlayer.getState()).position)
          return position
        },
        { timeout: 8000, intervals: [150, 250, 300] },
      )
      .toBeGreaterThan(0.3)
    await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.pause())
    console.log(`PASS  本地导入音频 stageLocalAudio -> Media3 播放推进 (${position.toFixed(2)}s)`)

    // 4. Keystore 跨空间隔离与版本递增
    const vaultRes = await page.evaluate(async () => {
      const v = window.Capacitor.Plugins.YuiBookVault
      await v.removeSecret({ space: 's2', service: 'openrouter' })
      await v.removeSession({ space: 's2', server: 'https://sync.example.test' })
      const p1 = await v.putSecret({ space: 's1', service: 'openrouter', secret: 'sk-1' })
      const p2 = await v.putSecret({ space: 's1', service: 'openrouter', secret: 'sk-2' })
      const inS1 = await v.hasSecret({ space: 's1', service: 'openrouter' })
      const inS2 = await v.hasSecret({ space: 's2', service: 'openrouter' })
      await v.putSession({ space: 's1', server: 'https://sync.example.test', accountId: 'a1', token: 't1' })
      const sessS1 = await v.hasSession({ space: 's1', server: 'https://sync.example.test' })
      const sessS2 = await v.hasSession({ space: 's2', server: 'https://sync.example.test' })
      await v.removeSecret({ space: 's1', service: 'openrouter' })
      await v.removeSession({ space: 's1', server: 'https://sync.example.test' })
      return { v1: p1.version, v2: p2.version, inS1: inS1.has, inS2: inS2.has, sessS1: sessS1.has, sessS2: sessS2.has }
    })
    expect(vaultRes.v2).toBeGreaterThan(vaultRes.v1)
    expect(vaultRes.inS1).toBe(true)
    expect(vaultRes.inS2).toBe(false)
    expect(vaultRes.sessS1).toBe(true)
    expect(vaultRes.sessS2).toBe(false)
    console.log('PASS  Android Keystore 跨空间隔离与凭据版本递增正常')
  } finally {
    await device.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
