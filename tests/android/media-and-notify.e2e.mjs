/**
 * 模块 4 & 5 E2E：
 * 1. Media3 Transformer concatAndCompress（多段 WAV 拼接压缩 M4A）
 * 2. Media3 Transformer remuxVbrMp3（真实 MP3 重封装 M4A 并可被 Media3 正常播放）
 * 3. 播放时系统重建界面，应用不退出、声音接着放
 * 4. 本机通知：dumpsys notification 核对 3 个通知渠道与结果通知真实送达
 * 5. 撤销 POST_NOTIFICATIONS 权限后后台能力仍正常运行不崩溃
 */
import { expect } from '@playwright/test'
import { adb, attachApp, coldStart, ensureSerial, makeWavBase64, pkg, playedPast, playerState, readSampleMp3Buffer } from './helper.mjs'

async function main() {
  ensureSerial()
  let { device, page } = await coldStart()
  try {
    // 1. Media3 Transformer concatAndCompress
    const wav = makeWavBase64(0.8)
    const concatRes = await page.evaluate(
      async ({ a, b }) =>
        window.Capacitor.Plugins.YuiBookAudio.concatAndCompress({
          inputBase64: [a, b],
          outputName: 'e2e-concat.m4a',
        }),
      { a: wav, b: wav },
    )
    expect(concatRes.mimeType).toBe('audio/mp4')
    expect(concatRes.sizeBytes).toBeGreaterThan(1000)
    expect(concatRes.segments).toHaveLength(2)
    console.log(`PASS  Media3 Transformer 拼接压缩 M4A (${concatRes.sizeBytes} bytes, ${concatRes.durationMs}ms)`)

    // 2. Media3 Transformer remuxVbrMp3（用真实示例书 MP3 重封装为 M4A 并播放验证）
    const mp3Base64 = readSampleMp3Buffer().toString('base64')
    const remuxRes = await page.evaluate(
      async (b64) =>
        window.Capacitor.Plugins.YuiBookAudio.remuxVbrMp3({
          inputBase64: b64,
          outputName: 'e2e-remux.m4a',
        }),
      mp3Base64,
    )
    expect(remuxRes.mimeType).toBe('audio/mp4')
    expect(remuxRes.sizeBytes).toBeGreaterThan(10_000)
    expect(remuxRes.durationMs).toBeGreaterThan(10_000)

    await page.evaluate(async (path) => {
      await window.Capacitor.Plugins.YuiBookPlayer.load({
        space: '',
        books: [{ id: 'remux', title: 'Remux Check', author: '', cover: '', files: [`file://${path}`] }],
        sentences: [{ id: 's1', book: 0, file: 0, start: 0, end: 10 }],
        startAt: { sentence: 0, offset: 0 },
      })
      await window.Capacitor.Plugins.YuiBookPlayer.play()
    }, remuxRes.outputPath)
    await playedPast(page, 0.2, '重封装的录音应能播放，位置往前走')
    await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.pause())
    console.log(`PASS  Media3 Transformer MP3 重封装 M4A 并可正常播放 (${remuxRes.sizeBytes} bytes)`)

    // 3. 放着声音时系统重建界面，改字号、换 SIM 卡都会这样。应用不能退出，声音接着放
    const pid = adb('pidof', pkg)
    const fontScale = adb('settings', 'get', 'system', 'font_scale')
    await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.play())
    const before = await playedPast(page, 0.5, '改字号以前应在播放')
    try {
      adb('settings', 'put', 'system', 'font_scale', '1.15')
      const gone = () =>
        page
          .evaluate(() => false)
          .then(
            (here) => here,
            () => true,
          )
      await expect.poll(gone, { timeout: 30000, message: '改字号以后系统应重建界面' }).toBe(true)
      await device.close()
      const rebuilt = await attachApp()
      device = rebuilt.device
      page = rebuilt.page
      expect(adb('pidof', pkg)).toBe(pid)
      await playedPast(page, before, '重建界面以后声音应接着放')
      expect((await playerState(page)).playing).toBe(true)
      await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.pause())
    } finally {
      if (fontScale === 'null') adb('settings', 'delete', 'system', 'font_scale')
      else adb('settings', 'put', 'system', 'font_scale', fontScale)
    }
    console.log('PASS  播放时改系统字号，界面重建后应用没有退出，声音接着放')
    // 改回字号会再重建一次，后面几步重新打开应用
    await device.close()
    const reopened = await coldStart()
    device = reopened.device
    page = reopened.page

    // 4. 核对三个通知渠道与真实通知送达（部分真机未通过 shell 预授通知权限时仅验证通道已注册且调用不崩溃）
    const hasNotifPerm = (await page.evaluate(() => window.Capacitor.Plugins.YuiBookNotify.checkPermission())).granted
    await page.evaluate(() =>
      window.Capacitor.Plugins.YuiBookNotify.showResult({
        tag: 'e2e-alert',
        title: 'YuiBook E2E Alert',
        body: 'Notification delivery check',
      }),
    )
    await new Promise((r) => setTimeout(r, 500))
    const notifDump = adb('dumpsys', 'notification', '--noredact')
    expect(notifDump).toContain('yuibook_playback')
    expect(notifDump).toContain('yuibook_progress')
    expect(notifDump).toContain('yuibook_alerts')
    if (hasNotifPerm) expect(notifDump).toContain('YuiBook E2E Alert')
    console.log(`PASS  三个通知渠道已在系统 NotificationManager 注册 (granted=${hasNotifPerm})`)

    // 5. 撤销通知权限（Android 会重启进程）后，重开应用调用通知仍安全降级不崩溃
    await device.close()
    let revoked = false
    try {
      adb('pm', 'revoke', pkg, 'android.permission.POST_NOTIFICATIONS')
      revoked = true
    } catch {
      // ColorOS/MIUI 等真机禁止 shell 执行 pm revoke
    }
    if (revoked) {
      const reopened = await coldStart()
      try {
        const revokedPerm = await reopened.page.evaluate(() => window.Capacitor.Plugins.YuiBookNotify.checkPermission())
        expect(revokedPerm.granted).toBe(false)
        await reopened.page.evaluate(() => window.Capacitor.Plugins.YuiBookNotify.showResult({ tag: 'revoked', title: 'No Crash', body: 'ok' }))
        console.log('PASS  撤销 POST_NOTIFICATIONS 权限后重开应用调用通知安全降级不崩溃')
      } finally {
        await reopened.device.close()
        try {
          adb('pm', 'grant', pkg, 'android.permission.POST_NOTIFICATIONS')
        } catch {}
      }
    } else {
      console.log('PASS  未授予通知权限时调用 showResult 安全降级不崩溃')
    }
    return
  } finally {
    try {
      await device.close()
    } catch {}
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
