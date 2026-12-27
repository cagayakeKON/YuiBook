import { GOOD } from '../../fakes/services.ts'
import { another, signIn, two } from '../accounts.ts'
import type { App } from '../pages/app.ts'
import { expect, test } from '../test.ts'

const sentence = '女は長い髪を枕に敷いて、輪郭の柔らかな瓜実顔をその中に横たえている。'
const note = '同一句的两处出处共用这条笔记'
const photoMeaning = '图片中的句子译文'
const picture = JSON.stringify({
  lang: 'ja',
  text: sentence,
  meaning: photoMeaning,
  note: '照片',
  parts: [],
  grammar: [],
  lines: [
    {
      t: sentence,
      m: photoMeaning,
      syntax: [
        { text: '女は', role: '主题', target: 2, detail: '照片里的女人' },
        { text: sentence.slice(2), role: '谓语', target: 0, detail: '' },
      ],
      note: '图片整句说明',
      parts: [{ t: '女', l: '女', r: 'おんな', p: 'NOUN', m: '照片中的女人' }],
      grammar: [{ title: '〜ている', m: '状态持续', detail: '表示持续的状态。' }],
    },
  ],
})

async function show(on: App) {
  await on.start('/favorites')
  const f = on.favorites
  await f.kind('sentence').click()
  await f.find('長い髪を枕に敷いて')
  await expect(f.items).toHaveCount(1, { timeout: 20000 })
  await f.open((await f.items.getAttribute('data-id')) ?? '')
  return f.detail
}

test('手机收藏书中句、桌面追加图片和笔记、平板对照两份详解，手机只撤销该书出处', async ({ app, browser, services, page }) => {
  test.setTimeout(120000)
  const { me, other: phone, close } = await two(app, browser)
  let tablet: App | undefined
  try {
    await phone.page.setViewportSize({ width: 390, height: 844 })
    const reader = await phone.openBook('yume')
    await reader.seeDetails('c001-0003', 0)
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'false')
    await reader.saveSentence.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'true')
    const d = await show(app)
    await expect(d.toBook).toContainText('夢十夜')
    await expect(d.origins).toHaveCount(0)
    await app.start()
    await app.connect('openrouter', GOOD.openrouter)
    services.pictureResponse = picture
    await app.start('/lookup')
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1] ?? '')
    await app.lookup.selectImage({ name: 'quote.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await expect(app.lookup.imageOpen).toContainText('女は長い髪')
    await expect(app.lookup.imageSave).toHaveAttribute('aria-pressed', 'false')
    await app.lookup.imageSave.click()
    await expect(app.lookup.imageSave).toHaveAttribute('aria-pressed', 'true')
    const desk = await show(app)
    await expect(desk.origins).toHaveCount(2)
    await app.lookup.studyTab('notes').click()
    await desk.write.click()
    await desk.input.fill(note)
    await desk.input.blur()
    await expect(desk.note).toHaveText(note)
    tablet = await another(browser)
    await tablet.page.setViewportSize({ width: 1180, height: 820 })
    await signIn(tablet, me)
    await expect(tablet.account.email).toHaveAttribute('data-id', me)
    await tablet.settings.dismiss()
    const detail = await show(tablet)
    const q = tablet.lookup
    await expect(detail.origins).toHaveCount(2, { timeout: 20000 })
    await detail.origins.filter({ hasText: '夢十夜' }).click()
    await expect(detail.toBook).toContainText('夢十夜')
    await expect(q.sourceImage).toBeHidden()
    await q.studyTab('grammar').click()
    await expect(detail.root).toContainText('横たえている')
    await detail.origins.filter({ hasNotText: '夢十夜' }).click()
    await expect(detail.root).toContainText(photoMeaning)
    await q.studyTab('words').click()
    await expect(detail.root).toContainText('照片中的女人')
    await q.studyTab('sentence').click()
    await expect(q.syntaxPiece).toHaveCount(2)
    await expect(detail.root).toContainText('图片整句说明')
    await q.studyTab('grammar').click()
    await expect(detail.root).toContainText('〜ている')
    await q.sourceImage.click()
    await expect(q.enlarged.locator('img')).toBeVisible({ timeout: 20000 })
    await q.zoomClose.click()
    await q.studyTab('notes').click()
    await expect(detail.note).toHaveText(note)
    await reader.saveSentence.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'false')
    await phone.undo.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'true')
    await reader.saveSentence.click()
    await expect(reader.saveSentence).toHaveAttribute('aria-pressed', 'false')
    await expect(detail.origins).toHaveCount(0, { timeout: 20000 })
    await expect(q.sourceImage).toBeVisible()
    await q.studyTab('notes').click()
    await expect(detail.note).toHaveText(note)
    expect(services.chats).toHaveLength(1)
  } finally {
    await tablet?.page.context().close()
    await close()
  }
})
