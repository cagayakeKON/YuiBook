/** 在专用模拟器上，使用真实的系统文件 URI、临时读权限和 AAC 录音。需要 ffmpeg。 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { novel, plates } from '../files/pdf.ts'
import { rain } from '../files/rain.ts'
import { lyrics } from '../files/recording.ts'
import { adb, adbHost, coldStart, ensureSerial, mainActivity, pkg } from './helper.mjs'

ensureSerial()
const work = mkdtempSync(join(tmpdir(), 'yuibook-open-'))
const prefix = `YuiBookOpen${Date.now()}`
const files = []
const view = (uri, type) => ['-a', 'android.intent.action.VIEW', '--grant-read-uri-permission', '-d', uri, '-t', type, '-p', pkg]
async function put(extension, type, bytes, more = '') {
  const name = `${prefix}${more}.${extension}`
  const path = `/sdcard/Download/${name}`
  const local = join(work, name)
  writeFileSync(local, bytes)
  adbHost('push', local, path)
  files.push(path)
  adb('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${path}`)
  const find = () =>
    adb('content', 'query', '--uri', 'content://media/external/file', '--projection', '_id:_display_name')
      .split('\n')
      .find((line) => line.endsWith(`=${name}`))
      ?.match(/_id=(\d+)/)?.[1]
  await expect.poll(find, { timeout: 15000 }).toBeTruthy()
  const uri = `content://media/external/file/${find()}`
  expect(adb('cmd', 'package', 'query-activities', '--brief', ...view(uri, type))).toContain(mainActivity)
  return { uri, name, type }
}
const open = ({ uri, type }) => expect(adb('am', 'start', '-W', ...view(uri, type))).toContain('Status: ok')

let session
try {
  const txt = await put('txt', 'text/plain', 'It was raining outside. She stood beside the window and watched the river.')
  const epub = await put('epub', 'application/epub+zip', rain())
  const pdf = await put('pdf', 'application/pdf', novel())
  const album = await put('pdf', 'application/pdf', plates('絵の駅'), 'Plates')
  const sound = join(work, 'sample.m4a')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '55', '-c:a', 'aac', sound])
  const m4a = await put('m4a', 'audio/x-m4a', readFileSync(sound))
  const m4b = await put('m4b', 'audio/mp4', readFileSync(sound))
  const lrc = await put('lrc', 'text/plain', lyrics().buffer)
  const resolves = (name) => adb('cmd', 'package', 'query-activities', '--brief', ...view(`content://files/Download/${name}`, 'application/octet-stream'))
  for (const ext of ['epub', 'pdf', 'txt', 'm4a', 'm4b', 'lrc']) expect(resolves(`sample.${ext}`)).toContain(mainActivity)
  expect(resolves('sample.docx')).not.toContain(mainActivity)
  if (Number(adb('getprop', 'ro.build.version.sdk')) >= 31) expect(resolves('sample.1.M4B')).toContain(mainActivity)
  session = await coldStart({ clearData: true, view: txt })
  const { by, page } = session
  await expect(by(ids.import.title)).toHaveValue(prefix, { timeout: 15000 })
  await expect(by(ids.import.submit)).toBeEnabled()
  await by(ids.import.cancel).click()
  await expect(by(ids.import.dialog)).toBeHidden()
  adb('input', 'keyevent', 'KEYCODE_HOME')
  open(epub)
  await expect(by(ids.import.title)).toHaveValue('雨の本')
  await expect(by(ids.import.chapters)).toBeVisible()
  await by(ids.import.cancel).click()
  await expect(by(ids.import.dialog)).toBeHidden()
  console.log('PASS  冷启动 TXT、后台打开 EPUB 均显示原有预览，取消后不导入')
  adb('input', 'keyevent', 'KEYCODE_HOME')
  open(pdf)
  await expect(by(ids.import.title)).toHaveValue('雨の駅', { timeout: 15000 })
  await expect(by(ids.import.opening)).toContainText('平塚先生が雪を見た。')
  await by(ids.import.cancel).click()
  await expect(by(ids.import.dialog)).toBeHidden()
  console.log('PASS  后台打开竖排 PDF，WebView 里读得出文字和编码')

  const book = page.locator(`[data-testid="${ids.app.bookItem}"][data-id="rasho"]`)
  const choose = async (file) => {
    open(file)
    await expect(by(ids.app.openFile)).toContainText(file.name)
    await by(ids.app.bookSearch).fill('羅生門')
    await expect(by(ids.app.bookItem)).toHaveCount(1)
    await book.click()
    await expect(by(ids.app.openFile)).toBeHidden()
    await expect(by(ids.sound.dialog)).toContainText(file.name)
    await expect(by(ids.sound.dialog)).toContainText('羅生門')
    await expect(by(ids.sound.dialogSubmit)).toBeEnabled()
  }
  open(m4a)
  await expect(by(ids.app.openFile)).toBeVisible()
  adb('input', 'keyevent', 'KEYCODE_BACK')
  await expect(by(ids.app.openFile)).toBeHidden()
  await expect(by(ids.sound.dialog)).toBeHidden()
  await choose(m4b)
  await choose(lrc)
  await expect(by(ids.sound.dialog)).toContainText(m4b.name)
  await by(ids.sound.dialogSubmit).click()
  await expect(by(ids.sound.dialog)).toBeHidden()
  await choose(m4a)
  await by(ids.sound.dialogCancel).click()
  await expect(by(ids.sound.dialog)).toBeHidden()
  await choose(lrc)
  await expect(by(ids.sound.dialog)).toContainText(m4b.name)
  await by(ids.sound.dialogCancel).click()
  await expect(by(ids.sound.dialog)).toBeHidden()
  console.log('PASS  选书、返回、连续选择 M4B 和 LRC、取消 M4A 替换、补歌词沿用原录音')

  // 未授予读权限。直接传文档 URI，系统会在应用尝试读取时拒绝。
  const denied = `content://com.android.externalstorage.documents/document/primary%3ADownload%2F${txt.name}`
  expect(adb('am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', denied, '-t', 'text/plain', '-p', pkg)).toContain('Status: ok')
  await expect(by(ids.app.openFileStatus)).toHaveAttribute('role', 'alert')
  await by(ids.app.openFileClose).click()
  await expect(by(ids.import.dialog)).toBeHidden()
  console.log('PASS  打不开的文件有提示，不新增书籍')

  adb('input', 'keyevent', 'KEYCODE_HOME')
  open(album)
  await expect(by(ids.import.title)).toHaveValue('絵の駅', { timeout: 15000 })
  await expect(by(ids.import.submit)).toBeEnabled()
  await by(ids.import.submit).click()
  const picture = page.locator(`[data-testid="${ids.reader.pictureOpen}"] img`).first()
  await expect(picture).toBeAttached({ timeout: 20000 })
  // 上半红、下半蓝：画出来没有歪，也没有带上旁边的字
  const seen = await picture.evaluate(async (el) => {
    await el.decode()
    const canvas = document.createElement('canvas')
    canvas.width = el.naturalWidth
    canvas.height = el.naturalHeight
    const c = canvas.getContext('2d')
    c.drawImage(el, 0, 0)
    const at = (y) => {
      const [r, , b] = c.getImageData(el.naturalWidth >> 1, y, 1, 1).data
      return r > 150 && b < 100 ? 'red' : b > 150 && r < 100 ? 'blue' : `${r},${b}`
    }
    return [at(4), at(el.naturalHeight - 5)]
  })
  expect(seen).toEqual(['red', 'blue'])
  console.log('PASS  PDF 的插图在 WebView 里画得出来，存好后显示在正文里')
} finally {
  await session?.device.close()
  for (const path of files) {
    try {
      adb('rm', '-f', path)
    } catch {
      console.warn('模拟器断开，未能清理本次测试文件', path)
      break
    }
  }
  rmSync(work, { recursive: true, force: true })
}
