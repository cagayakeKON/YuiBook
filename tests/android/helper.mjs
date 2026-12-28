import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _android, expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'

export const rootDir = fileURLToPath(new URL('../..', import.meta.url))
/** 强制固定独立隔离测试包，不可通过环境变量覆盖到开发包 app.yuibook.reader */
export const pkg = 'app.yuibook.reader.e2e'
export const mainActivity = `${pkg}/app.yuibook.reader.MainActivity`
export const serial = process.env.YUIBOOK_TEST_ANDROID_SERIAL || ''

/**
 * 安装或写入任何测试数据前强制校验目标设备与包名：
 * 1. 必须是本地专用模拟器 (emulator-XXXX)，绝不操作日常真机
 * 2. 目标包必须是独立的 app.yuibook.reader.e2e 且为 DEBUGGABLE
 */
export function ensureSerial() {
  if (!/^emulator-\d+$/.test(serial)) {
    throw new Error(`拒绝执行：目标 ${serial || '(未指定)'} 不是专用模拟器 (emulator-XXXX)`)
  }
  const dump = adb('dumpsys', 'package', pkg)
  if (!dump.includes('DEBUGGABLE')) throw new Error(`目标隔离测试包 ${pkg} 未安装或不是 Debug/E2E 包`)
}

export function adb(...args) {
  return execFileSync('adb', ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 45000, maxBuffer: 32 * 1024 * 1024 }).trim()
}

export function adbHost(...args) {
  return execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', timeout: 45000, maxBuffer: 32 * 1024 * 1024 }).trim()
}

export function adbReverse(...args) {
  return execFileSync('adb', ['-s', serial, 'reverse', ...args], { encoding: 'utf8', timeout: 15000 }).trim()
}

export async function coldStart(options = { clearData: false }) {
  if (options.clearData) {
    adb('pm', 'clear', pkg)
    try {
      adb('pm', 'grant', pkg, 'android.permission.POST_NOTIFICATIONS')
    } catch {
      // ignore
    }
  }
  adb('am', 'force-stop', pkg)
  adb('am', 'start', '-W', ...(options.view ? ['-a', 'android.intent.action.VIEW', '--grant-read-uri-permission', '-d', options.view.uri, '-t', options.view.type, '-p', pkg] : ['-n', mainActivity]))
  return attachApp()
}

/** 也可连接由系统通知启动的应用，避免测试再发一次启动 Intent。 */
export async function attachApp() {
  const devices = await _android.devices({ omitDriverInstall: true })
  const device = devices.find((item) => item.serial() === serial)
  // 同时连着其他设备时，释放本次枚举产生的多余连接，否则测试完成后 Node 仍在等 ADB。
  await Promise.all(devices.filter((item) => item !== device).map((item) => item.close()))
  if (!device) throw new Error(`找不到指定的模拟器：${serial}`)
  try {
    const view = await device.webView({ pkg }, { timeout: 45000 })
    const page = await view.page()
    page.setDefaultTimeout(25000)
    const by = (id) => page.getByTestId(id)
    await expect(by(ids.shelf.openBook)).toHaveAttribute('data-id', 'yume', { timeout: 45000 })
    return { device, page, by }
  } catch (e) {
    await device.close()
    throw e
  }
}

export function makeWavBase64(durationSec = 1.0, sampleRate = 24000, freqHz = 440) {
  const numSamples = Math.floor(durationSec * sampleRate)
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < numSamples; i++) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 6000), 44 + i * 2)
  }
  return buf.toString('base64')
}

export function readSampleMp3Buffer() {
  return readFileSync(join(rootDir, 'apps/web/public/samples/yume/audio.mp3'))
}
