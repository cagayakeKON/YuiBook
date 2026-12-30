import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, SOON, test } from '../windows/world.ts'
import { builds, Home, isolation, TYPES } from './home.ts'

test.beforeAll(async () => {
  test.skip((await isolation()) === null, '这里装会写进用户自己的注册表')
})

test('装在当前用户自己的文件夹里，只加进“打开方式”；从资源管理器带着文件打开；卸载只删自己的，书留着', async ({ open }) => {
  const { from, fileOf } = builds()
  const home = new Home()
  const before = await home.registry()
  try {
    await home.check()
    expect(await home.install(fileOf(from))).toBe(0)
    expect(existsSync(home.program)).toBe(true)
    expect(home.shortcuts()).toEqual(['YuiBook Test.lnk'])
    const after = await home.registry()
    expect(after.version).toBe(from.versionName)
    expect(after.defaults, '不改默认程序').toEqual(before.defaults)
    expect(after.own).toHaveLength(5)
    for (const type of TYPES) expect(after.openWith[type]?.toSorted()).toEqual([...(before.openWith[type] ?? []), `app.yuibook.desktop.test.${['.epub', '.pdf', '.txt'].includes(type) ? 'book' : 'sound'}`].toSorted())

    // 资源管理器就是这样带着文件启动的。名字里有空格、假名和横线
    const file = join(home.root, '-灯台 と 猫.txt')
    writeFileSync(file, `灯台と猫\n\n${'猫は灯台の上で海を見ていた。\n'.repeat(12)}`)
    const { app, quit } = await open({ installed: home, offline: true, args: [file] })
    await expect(app.importing.dialog).toBeVisible(SOON)
    await expect(app.importing.title).toHaveValue('-灯台 と 猫')
    await app.importing.submit.click()
    await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
    const id = (await app.reader.root.getAttribute('data-id')) ?? ''
    await quit()

    await home.uninstall()
    expect(await home.registry()).toEqual(before)
    expect(home.shortcuts()).toEqual([])
    expect(readdirSync(join(home.root, 'AppData\\Local\\Programs'))).toEqual([])

    // 卸载不动书库，重新装上还在
    expect(await home.install(fileOf(from))).toBe(0)
    const again = await open({ installed: home, offline: true })
    await expect(again.app.shelf.book(id)).toBeVisible(SOON)
    await again.quit()
  } finally {
    await home.close()
  }
  expect(await home.registry()).toEqual(before)
})
