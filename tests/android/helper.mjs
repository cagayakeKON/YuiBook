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
  // adb 自己认 ANDROID_ADB_SERVER_PORT，Playwright 不认。传过去，两边才连到同一个 adb
  const port = Number(process.env.ANDROID_ADB_SERVER_PORT) || undefined
  const devices = await _android.devices({ omitDriverInstall: true, port })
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

const layout = '/data/local/tmp/yuibook-e2e-layout.xml'
/** 系统界面当前的控件，一个一项。界面在动时 uiautomator 会读不出来，当作还没有 */
function systemNodes() {
  try {
    return adb(`rm -f ${layout}; uiautomator dump ${layout} >/dev/null 2>&1; cat ${layout} 2>/dev/null; rm -f ${layout}`).split('<node ').slice(1)
  } catch {
    return []
  }
}
/** 控件的中心点，没有就是 undefined。match 是对单个控件的正则，或者从全部控件里挑一个的函数 */
export function systemSpot(match) {
  const nodes = systemNodes()
  const node = typeof match === 'function' ? match(nodes) : nodes.find((node) => match.test(node))
  const box = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!box) return
  const [left, top, right, bottom] = box.slice(1).map(Number)
  return [left + right, top + bottom].map((sum) => String(Math.floor(sum / 2)))
}
/**
 * 点系统界面（通知栏、选图）里的控件。它比应用慢，还有展开的动画：
 * 一直读到控件出现，并且连着两次在同一个位置才点。只读一次会读到空的，或者点偏
 */
export async function tapSystem(match, { timeout = 35000, message = `系统界面里找不到 ${match}`, before } = {}) {
  let spot
  await expect
    .poll(
      () => {
        before?.()
        const last = spot?.join()
        spot = systemSpot(match)
        return spot !== undefined && spot.join() === last
      },
      { timeout, message },
    )
    .toBe(true)
  adb('input', 'tap', ...spot)
}

/** 正在前台的界面，写着包名 */
export const resumed = () =>
  adb('dumpsys', 'activity', 'activities')
    .split('\n')
    .find((line) => line.includes('ResumedActivity')) ?? ''
/** 在系统选图里点了照片以后。有的样式直接返回，有的还要点一次“完成”，同一台模拟器也会变。点到回应用为止 */
export const finishPicking = () =>
  expect
    .poll(
      () => {
        if (resumed().includes(pkg)) return true
        const done = systemSpot(/text="(?:Done|完成|确定|Add|添加)"/)
        if (done) adb('input', 'tap', ...done)
        return false
      },
      { timeout: 20000, message: '选好照片后应回到应用' },
    )
    .toBe(true)

export const playerState = (page) => page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
/** 等声音真的往前走，返回放到的位置。慢的模拟器出声晚，不按固定的时间去查 */
export async function playedPast(page, seconds, message) {
  let position = 0
  await expect
    .poll(
      async () => {
        position = (await playerState(page)).position
        return position
      },
      { timeout: 15000, message },
    )
    .toBeGreaterThan(seconds)
  return position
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
