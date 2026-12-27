import { ids } from '@yuibook/web/src/testids.ts'
import { lyrics } from '../../files/recording.ts'
import { expect, test, text, withoutTestId } from '../test.ts'

for (const [lang, colorScheme] of [
  ['zh-Hans', 'light'],
  ['en', 'dark'],
] as const) {
  test.describe(lang, () => {
    test.use({ locale: lang, colorScheme })
    test('打开歌词先按书名选书，取消不读文件，未配录音的书可以接着选择录音', async ({ app, page }) => {
      let reads = 0
      await page.route('**/_capacitor_content_/tests/1', (route) => {
        reads++
        return route.fulfill({ body: lyrics().buffer, contentType: 'text/plain' })
      })
      await page.addInitScript(() => {
        Object.assign(window, {
          Capacitor: {
            getPlatform: () => 'android',
            convertFileSrc: () => `${location.origin}/_capacitor_content_/tests/1`,
            Plugins: {
              OpenFile: {
                addListener(_name: string, receive: (info: object) => void) {
                  const open = () => receive({ name: '第一卷.第1章.LRC', type: 'text/plain', uri: 'content://tests/1' })
                  window.addEventListener('test-open-file', open)
                  return { remove: () => window.removeEventListener('test-open-file', open) }
                },
              },
            },
          },
        })
      })
      const open = () => page.evaluate(() => window.dispatchEvent(new Event('test-open-file')))
      await app.start()
      await open()
      const chooser = app.get(ids.app.openFile)
      await expect(chooser).toContainText(text('import', 'chooseLyricsBook', {}, lang))
      expect(await withoutTestId(page)).toEqual([])
      await app.get(ids.app.openFileClose).click()
      await expect(chooser).toBeHidden()
      expect(reads).toBe(0)
      await open()
      const search = app.get(ids.app.bookSearch)
      await search.fill('missing-book')
      await expect(app.get(ids.app.openFileStatus)).toContainText('missing-book')
      await search.fill('羅生門')
      await expect(app.get(ids.app.bookItem)).toHaveCount(1)
      await app.get(ids.app.bookItem, 'rasho').click()
      await expect(app.recording.dialog).toContainText('第一卷.第1章.LRC')
      await expect(app.recording.status).toHaveAttribute('data-state', 'ready')
      await expect(app.recording.submit).toBeDisabled()
      expect(reads).toBe(1)
    })
  })
}
