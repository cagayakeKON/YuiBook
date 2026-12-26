import { BOOKS, SYNC, UNLISTED } from '../../fakes/hosts.ts'
import type { App } from '../pages/app.ts'
import { axeProblems, layoutProblems } from '../screens/look.ts'
import { expect, fill, openServer, SOON, signIn, synced, test, text } from './world.ts'

/** 选服务器的窗口，每一步在两种颜色下都放得下、念得出来。平时那几个尺寸的检查在 screens.spec.ts */
for (const [locale, lang] of [
  ['zh-CN', 'zh-Hans'],
  ['en-US', 'en'],
] as const)
  test.describe(lang, () => {
    test.use({ locale })
    test('换服务器的每一步都放得下，深色浅色都查', async ({ app, net }, info) => {
      const look = async (name: string, of: App = app) => {
        for (const colorScheme of ['light', 'dark'] as const) {
          await of.page.emulateMedia({ colorScheme })
          expect.soft(await layoutProblems(of.page), `${name} ${colorScheme}`).toEqual([])
          expect.soft(await axeProblems(of.page), `${name} ${colorScheme}`).toEqual([])
          await of.page.screenshot({ path: info.outputPath(`${name}-${colorScheme}.png`) })
        }
      }
      await openServer(app)
      await look('default')
      const long = `${UNLISTED.replace('unlisted', 'a-rather-long-name-for-one-single-server.and-another-part')}:8443`
      await fill(app, long)
      await app.server.save.click()
      await expect(app.server.status).toContainText(text('account', 'server.said.blocked', { host: new URL(long).host }, lang))
      await look('blocked')
      await fill(app, SYNC)
      await app.server.test.click()
      await expect(app.server.status).toHaveAttribute('data-state', 'good')
      await look('good')
      await app.server.cancel.click()
      await app.account.signIn.click()
      await expect(app.server.target).toContainText(new URL(BOOKS).host)
      await look('sign-in')
      await app.account.cancel.click()
      await app.settings.dismiss()
      await signIn(app, BOOKS)
      await synced(app)
      await look('signed-in')
      await app.server.open.click()
      await fill(app, SYNC)
      await app.server.save.click()
      await expect(app.server.confirm).toBeVisible()
      await look('leave')
      net.cut(BOOKS)
      await app.server.confirm.click()
      await expect(app.server.retry).toBeVisible(SOON)
      await look('stuck')
      await app.server.confirm.click()
      await expect(app.account.signIn).toBeVisible(SOON)
      await look('switched')
      await app.server.open.click()
      await look('custom')
    })
  })
