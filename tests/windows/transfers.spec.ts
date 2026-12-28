import { createHash } from 'node:crypto'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addBook } from '../e2e/accounts.ts'
import { signIn, synced, use } from '../e2e/servers/world.ts'
import { SYNC } from '../fakes/hosts.ts'
import type { Net } from '../fakes/net.ts'
import { large } from '../files/recording.ts'
import { type Device, expect, people, SOON, test } from './world.ts'

const PARTS = '/api/files/parts/'
/** 一片的大小，和服务器约好的 */
const PART = 4 * 1024 * 1024
async function enter({ app }: Device) {
  await use(app, SYNC)
  await expect(app.server.dialog).toBeHidden(SOON)
  await signIn(app, SYNC)
  await app.settings.dismiss()
}
/** 服务器确认收下、或者完整给出去的分片 */
const settled = (net: Net, method: string) =>
  net
    .to(SYNC, PARTS)
    .filter((s) => s.method === method && s.status >= 200 && s.status < 300 && !s.open)
    .map((s) => s.path.slice(PARTS.length))
const repeated = (list: string[]) => list.filter((one, i) => list.indexOf(one) !== i)
/** 已经写进磁盘、核对过的分片 */
function pieces(data: string) {
  const root = join(data, 'cache')
  return existsSync(root) ? readdirSync(root, { recursive: true, encoding: 'utf8' }).flatMap((path) => (path.endsWith('.part') ? [path.replace(/^.*_/, '').slice(0, -5)] : [])) : []
}

test('40 MB 的录音：上传时结束后台进程、下载时强行结束应用，确认过的分片不再传，另一台听得到', async ({ open, net }, info) => {
  await people(net)
  const one = await open()
  await enter(one)
  const id = await addBook(one.app)
  await one.app.openBook(id)
  await one.app.reader.openSound()
  await one.app.reader.sound.upload.click()
  // 太大的不能直接塞给网页，先写成文件
  const sound = info.outputPath('長い朗読.m4b')
  const { buffer } = large('長い朗読.m4b', 40)
  writeFileSync(sound, buffer)
  // 书的正文、插图也是一片一片传的，只数录音自己的
  const mine = Array.from({ length: Math.ceil(buffer.length / PART) }, (_, i) =>
    createHash('sha256')
      .update(buffer.subarray(i * PART, (i + 1) * PART))
      .digest('hex'),
  )
  const sent = () => settled(net, 'PUT').filter((hash) => mine.includes(hash))
  // 让第三片停在代理，避免服务器已写入但响应随进程一起消失，导致只观察到九次成功。
  const third = PARTS + mine[2]
  net.stuck.add(SYNC + third)
  try {
    await one.app.recording.sound.setInputFiles(sound)
    await one.app.recording.submit.click()
    await expect.poll(() => net.to(SYNC, third).some((s) => s.open), { timeout: 60_000 }).toBe(true)
    expect(sent().toSorted()).toEqual(mine.slice(0, 2).toSorted())
    await one.killWorker()
  } finally {
    net.stuck.delete(SYNC + third)
  }
  await expect.poll(() => sent().length, { timeout: 90_000 }).toBeGreaterThanOrEqual(mine.length)
  await one.app.start()
  await synced(one.app)
  expect(sent().toSorted(), '每一片正好传一次').toEqual(mine.toSorted())

  const two = await open()
  await enter(two)
  const cloud = two.app.shelf.cloudBadge(id)
  await expect(cloud).toHaveAttribute('data-state', 'away', SOON)
  net.seen = []
  await two.app.shelf.menu(id, 'Download')
  await expect.poll(() => pieces(two.data).length, { timeout: 60_000 }).toBeGreaterThan(2)
  await two.kill()
  const kept = pieces(two.data)
  net.seen = []
  const again = await open({ data: two.data })
  await expect(again.app.shelf.cloudBadge(id)).toHaveCount(0, SOON)
  // 断了网也能放，说明整份都在本机
  net.cut(SYNC)
  await again.app.openBook(id)
  await again.app.reader.toggleSound()
  await expect.poll(async () => (await again.app.heard()).at(-1), SOON).toMatch(/^录音 /)
  expect(settled(net, 'GET').filter((hash) => kept.includes(hash))).toEqual([])
  expect(repeated(settled(net, 'GET'))).toEqual([])
})
