import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GOOD } from '../fakes/services.ts'
import { sentencesIn } from '../fakes/writer.ts'
import { counted, file } from '../files/rain.ts'
import { type Device, expect, SOON, test, text } from './world.ts'

const AI = 'https://openrouter.ai'
/** 问过的句子。不算问人名的 */
const asked = (services: { chats: Parameters<typeof sentencesIn>[0][] }) => services.chats.map(sentencesIn).filter((s) => s.length)
const twice = (list: string[][]) => list.flat().filter((s, i, all) => all.indexOf(s) !== i)
/** 后台进程存在磁盘上的结果 */
const saved = (data: string, end: string) => {
  const home = join(data, 'jobs/guest/ai')
  return existsSync(home) ? readdirSync(home).flatMap((job) => readdirSync(join(home, job)).filter((name) => name.endsWith(`.${end}`))).length : 0
}
/** 导入一本，准备第二章的解释 */
async function preparing({ app }: Device) {
  await app.connect('openrouter', GOOD.openrouter)
  await app.openImport.click()
  await app.importing.file.setInputFiles(file(counted()))
  await app.importing.submit.click()
  await expect(app.reader.root).toHaveAttribute('data-state', 'ready')
  const id = (await app.reader.root.getAttribute('data-id')) ?? ''
  await app.start()
  await app.shelf.menu(id, 'Prepare')
  await expect(app.prepare.chapter('c003').getByRole('checkbox')).toBeEnabled()
  await app.prepare.quick('all').click()
  await app.prepare.speed('fast').click()
  return id
}
const requests = ({ page }: Device) =>
  page.evaluate(
    () =>
      new Promise<number>((done, fail) => {
        const opening = indexedDB.open('yuibook-usage')
        opening.onerror = () => fail(opening.error)
        opening.onsuccess = () => {
          const all = opening.result.transaction('days').objectStore('days').getAll()
          all.onsuccess = () => {
            opening.result.close()
            done((all.result as { use: string; requests: number }[]).filter((r) => r.use === 'text').reduce((n, r) => n + r.requests, 0))
          }
        }
      }),
  )

test('付过钱的结果存好了、界面还没有收就强行结束：重开直接收下，不再问，用量只记一次', async ({ open, services }) => {
  const first = await open()
  await preparing(first)
  services.thinking = 1500
  await first.app.prepare.start.click()
  await expect.poll(() => asked(services).length, SOON).toBeGreaterThan(1)
  // 界面卡住不动，后台进程照样把回答存下来
  void first.page
    .evaluate(() => {
      for (const end = Date.now() + 30_000; Date.now() < end; );
    })
    .catch(() => undefined)
  await expect.poll(() => saved(first.data, 'out'), SOON).toBeGreaterThan(1)
  await expect.poll(() => saved(first.data, 'sent'), SOON).toBe(0)
  const before = asked(services)
  await first.kill()

  services.thinking = 0
  const again = await open({ data: first.data })
  await again.app.jobs.entry.click()
  await expect(again.app.jobs.row('done')).toHaveCount(3, { timeout: 60_000 })
  expect(twice(asked(services))).toEqual([])
  expect(asked(services).slice(0, before.length)).toEqual(before)
  expect(saved(first.data, 'out')).toBe(0)
  await expect.poll(() => requests(again)).toBe(services.chats.length)
})

test('请求发出去以后强行结束：不知道算没算钱，重开不自动再发；点了继续才重发，做完的不重做', async ({ open, services }) => {
  const first = await open()
  await preparing(first)
  // 放行第一批，从第二批起扣住真实收到的请求，直到进程退出，避免固定等待期间请求已经完成。
  const gate = Promise.withResolvers<void>()
  let batches = 0
  services.beforeChatReply = async (request) => {
    if (sentencesIn(request).length && ++batches > 1) await gate.promise
  }
  try {
    await first.app.prepare.start.click()
    await expect.poll(() => batches > 1 && saved(first.data, 'sent') > 0, SOON).toBe(true)
    await first.kill()
  } finally {
    services.beforeChatReply = undefined
    gate.resolve()
  }
  const before = services.chats.length

  const again = await open({ data: first.data })
  await again.app.jobs.entry.click()
  const failed = again.app.jobs.row('failed')
  await expect(failed.first()).toContainText(text('jobs', 'failed.uncertain').slice(0, 14), SOON)
  const stopped = await failed.count()
  const sent = asked(services).flat()
  await again.page.waitForTimeout(3000)
  expect(
    asked(services)
      .flat()
      .filter((s, i) => i >= sent.length && sent.includes(s)),
  ).toEqual([])
  expect(services.chats.length).toBeGreaterThanOrEqual(before)
  for (let left = stopped; left; left--) await failed.first().getByTestId('jobs-retry-button').click()
  // 上次已经做完的那几章，重开以后不再列出来
  await expect.poll(async () => (await again.app.jobs.rows.count()) === (await again.app.jobs.row('done').count()), { timeout: 60_000 }).toBe(true)
  const unique = new Set(asked(services).flat())
  for (let n = 0; n < 48; n++) for (const from of [100, 200, 300]) expect(unique.has(`${from + n}番目の駅で、旅人は静かに雨を見ていた。`)).toBe(true)
})

test('后台进程被结束：自己再起来，已经存好的不重做，在途的等人决定', async ({ open, services }) => {
  const device = await open()
  await preparing(device)
  services.thinking = 1500
  await device.app.prepare.start.click()
  await expect.poll(() => asked(services).length, SOON).toBeGreaterThan(1)
  const old = await device.killWorker()
  services.thinking = 0
  await expect.poll(async () => ![0, old].includes(await device.worker()), SOON).toBe(true)
  const failed = device.app.jobs.row('failed')
  await device.app.jobs.entry.click()
  await expect(failed.first()).toBeVisible(SOON)
  const list = asked(services)
  await device.page.waitForTimeout(2000)
  expect(twice(asked(services))).toEqual(twice(list))
  for (let left = await failed.count(); left; left--) await failed.first().getByTestId('jobs-retry-button').click()
  await expect(device.app.jobs.row('done')).toHaveCount(3, { timeout: 60_000 })
})

test('自己停下的，强行结束再打开也还停着；网络断了自己等，连上以后接着做，没发出去的不算', async ({ open, net, services }) => {
  const first = await open()
  await preparing(first)
  services.thinking = 1500
  await first.app.prepare.start.click()
  await expect.poll(() => asked(services).length, SOON).toBeGreaterThan(0)
  await first.app.jobs.entry.click()
  await first.app.jobs.pauseAll.click()
  await expect(first.app.jobs.row('paused')).toHaveCount(3, SOON)
  await expect.poll(() => saved(first.data, 'sent'), SOON).toBe(0)
  await first.page.waitForTimeout(500)
  await first.kill()
  const before = services.chats.length

  services.thinking = 0
  const again = await open({ data: first.data })
  await again.app.jobs.entry.click()
  await expect(again.app.jobs.row('paused')).toHaveCount(3, SOON)
  await again.page.waitForTimeout(3000)
  expect(services.chats.length).toBe(before)

  net.unplug(AI)
  await again.app.jobs.resumeAll.click()
  await again.page.waitForTimeout(3000)
  await expect(again.app.jobs.row('failed')).toHaveCount(0)
  expect(services.chats.length).toBe(before)
  net.unplugged.clear()
  await expect(again.app.jobs.row('done')).toHaveCount(3, { timeout: 90_000 })
  expect(twice(asked(services))).toEqual([])
})
test('睡了一觉醒来：断网时越等越久，一醒马上接着做，不用等到下一次；没有一句问两遍', async ({ open, net, services }) => {
  const device = await open()
  await preparing(device)
  net.unplug(AI)
  await device.app.prepare.start.click()
  // 等过几轮，下一次已经排在几十秒以后
  await device.page.waitForTimeout(20_000)
  expect(services.chats).toHaveLength(0)
  net.unplugged.clear()
  await device.page.waitForTimeout(1000)
  expect(services.chats).toHaveLength(0)
  // 真的睡眠要人来试，这里只模拟 Windows 醒来时的那个通知
  await device.electron.evaluate(({ powerMonitor }) => powerMonitor.emit('resume'))
  await expect.poll(() => services.chats.length, { timeout: 5000 }).toBeGreaterThan(0)
  await device.app.jobs.entry.click()
  await expect(device.app.jobs.row('done')).toHaveCount(3, { timeout: 60_000 })
  expect(twice(asked(services))).toEqual([])
})
