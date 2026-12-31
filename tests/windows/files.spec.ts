import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ids } from '@yuibook/web/src/testids.ts'
import { EVIL } from '../fakes/hosts.ts'
import { illustrated } from '../files/pdf.ts'
import { rain } from '../files/rain.ts'
import { lyrics } from '../files/recording.ts'
import { expect, SOON, test } from './world.ts'

/** 名字里有中文、空格，还有以横线开头的，放在很深的文件夹里 */
function shelf(root: string) {
  const deep = join(root, 'ユーザー の 本 と 录音', ...Array.from({ length: 6 }, (_, i) => `很长的文件夹名字 ${i} ${'あ'.repeat(20)}`))
  mkdirSync(deep, { recursive: true })
  return (name: string, content: string | Uint8Array) => {
    const path = join(deep, name)
    writeFileSync(path, content)
    return path
  }
}
const story = (n: number) => Array.from({ length: 30 }, (_, i) => `The keeper counted ${i + n} ships before the lamp was lit again.`).join('\n')

test('从资源管理器双击：第一次启动就打开预览；开着时再双击两个，一个一个问，取消一个不影响下一个', async ({ open, net }, info) => {
  const put = shelf(info.outputPath('文件'))
  const epub = put('雨の本 – 第1巻 (完).epub', rain())
  const first = await open({ offline: true, args: [epub] })
  const { app } = first
  await expect(app.importing.title).toHaveValue('雨の本', SOON)
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')

  // 两次启动几乎同时发生，都交给开着的这一个
  await Promise.all([first.again(put('-- dash first.txt', story(1))), first.again(put('Second Story.txt', story(200)))])
  await expect(app.importing.title).toBeVisible(SOON)
  const one = await app.importing.title.inputValue()
  expect(['-- dash first', 'Second Story']).toContain(one)
  await app.importing.cancel.click()
  await expect(app.importing.title).toHaveValue(one === 'Second Story' ? '-- dash first' : 'Second Story')
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  expect(net.seen).toEqual([])
})

test('断网时双击竖排 PDF：读得出文字、封面、插图和章节，换过方向再导入，接着能读', async ({ open, net }, info) => {
  const put = shelf(info.outputPath('文件'))
  const { app } = await open({ offline: true, args: [put('雨の駅 – 竖排 (1).pdf', illustrated('雨の駅'))] })
  await expect(app.importing.title).toHaveValue('雨の駅', SOON)
  await expect(app.importing.opening).toContainText('平塚先生が雪を見た。')
  await expect(app.importing.chapters).toContainText('第二章　夜')
  await expect(app.importing.dialog.locator('img')).toHaveAttribute('src', /^(?:blob|data):/)
  await app.importing.pdfOptions.click()
  await app.importing.pdfDirection('vertical').click()
  await expect(app.importing.submit).toBeEnabled()
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready', SOON)
  expect(await app.reader.plain('c002-0002')).toBe('平塚先生が雪を見た。')
  // 第四章的图要用随包带着的解码器，断网也画得出来
  await app.reader.goTo('c005')
  await expect(app.reader.picture.open).toHaveCount(1, SOON)
  await app.reader.picture.open.scrollIntoViewIfNeeded()
  await app.reader.picture.open.click()
  await expect(app.reader.picture.dialog.getByRole('img')).toHaveJSProperty('naturalWidth', 150)
  await app.reader.picture.close.click()
  expect(net.seen).toEqual([])
})

test('录音和歌词先选书；几十 MB 的录音一段一段读完；取消以后记号马上作废', async ({ open }, info) => {
  const put = shelf(info.outputPath('文件'))
  const sound = Buffer.alloc(40_000_000, 1)
  sound.write('ok')
  const device = await open({ offline: true })
  const { app, page } = device
  await device.again(put('朗読 第一章.m4b', sound), put('朗読 第一章.lrc', lyrics().buffer))
  const chooser = app.get(ids.app.openFile)
  await expect(chooser).toContainText('朗読 第一章.m4b', SOON)
  await app.get(ids.app.bookSearch).fill('羅生門')
  await app.get(ids.app.bookItem, 'rasho').click()
  await expect(app.recording.dialog).toContainText('朗読 第一章.m4b', SOON)
  // 歌词排在后面，录音的窗口关了才问
  await expect(chooser).toBeHidden()
  await app.recording.cancel.click()
  await expect(chooser).toContainText('朗読 第一章.lrc')
  await app.get(ids.app.openFileClose).click()
  await expect(chooser).toBeHidden()

  // 只认记号。路径和编出来的记号都读不到
  const said = await page.evaluate(async () => {
    const bridge = (window as unknown as { yuibookDesktop: { filesRead(input: unknown): Promise<unknown> } }).yuibookDesktop
    const read = (handle: string) =>
      bridge.filesRead({ handle, offset: 0, length: 5 }).then(
        () => 'ok',
        (e: Error) => e.message,
      )
    return [await read('C:\\Windows\\win.ini'), await read(crypto.randomUUID())]
  })
  expect(said).toEqual(['files.handle', 'files.handle'])
})

test('不见了的、空的、坏的和太大的文件都说得出原因，书架上不多出东西；不认识的类型不理', async ({ open }, info) => {
  const put = shelf(info.outputPath('文件'))
  const device = await open({ offline: true })
  const { app } = device
  const gone = put('没有了.epub', 'x')
  rmSync(gone)
  const status = app.get(ids.app.openFileStatus)
  for (const path of [gone, put('空的.txt', ''), put('太大.txt', Buffer.alloc(201 * 1024 * 1024, 97))]) {
    await device.again(path)
    await expect(status, path).toBeVisible(SOON)
    await expect(status).toHaveAttribute('role', 'alert')
    await app.get(ids.app.openFileClose).click()
    await expect(status).toBeHidden()
  }
  await device.again(put('坏的.epub', 'not a zip'))
  await expect(app.importing.dialog).toBeVisible(SOON)
  await expect(app.importing.submit).toBeDisabled()
  await app.importing.cancel.click()
  await expect(app.importing.dialog).toBeHidden()
  await device.again(put('程序.exe', 'MZ'), `${EVIL}/book.epub`, '\\\\?\\C:\\Windows\\win.ini', '--yuibook=evil')
  await device.page.waitForTimeout(500)
  await expect(app.importing.dialog).toBeHidden()
  await expect(app.get(ids.app.openFile)).toBeHidden()
})
