import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createApp } from './app.ts'
import { epochOf, openDb } from './db/index.ts'
import { codeOf, Device, joined, PASSWORD, type Server, startServer, URL_HERE } from './testing/device.ts'
import { CLAUDE, Outside } from './testing/outside.ts'

const DAY = 24 * 3600 * 1000
let server: Server
beforeEach(async () => {
  server = await startServer()
})
afterEach(() => {
  vi.useRealTimers()
  server.close()
})
const invite = () => codeOf(server.accounts.invite())
const users = () => (server.db.prepare('SELECT count(*) AS n FROM user').get() as { n: number }).n

test('退出失败不返回成功，账号不符时改密和退出都被拒绝', async () => {
  const d = await joined(server, 'session@example.com')
  for (const path of ['sign-out', 'change-password']) {
    const result = await d.send('POST', `/api/auth/${path}`, { currentPassword: PASSWORD, newPassword: 'new long password' }, { 'x-yuibook-account': 'wrong' })
    expect(result.body).toEqual({ problem: 'otherAccount' })
  }
  server.db.exec("CREATE TRIGGER keep_session BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT,'private-address'); END")
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect((await d.send('POST', '/api/auth/sign-out', {})).status).toBe(500)
  expect(JSON.stringify(log.mock.calls)).not.toContain('private-address')
  expect((await d.account()).email).toBe('session@example.com')
})
test('隔离磁盘备份恢复演练，普通维护不碰进行中的授权，恢复后要核验管理员身份', async () => {
  const admin = await joined(server, 'admin@example.com', { admin: true })
  const app = new Outside(server, 'Claude', CLAUDE)
  await app.connect(admin)
  const oldEpoch = epochOf(server.db)
  const oldLink = invite()
  const data = server.data
  mkdirSync(data)
  const file = join(data, 'yuibook.db')
  await server.db.backup(file)
  expect((await new Device(server).useLink(oldLink, 'user@example.com')).status).toBe(200)
  expect((await admin.send('DELETE', `/api/apps/${app.known?.client_id}`)).status).toBe(200)
  expect((await admin.send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'another long one' })).status).toBe(200)
  await admin.send('POST', '/api/auth/sign-out', {})
  const secret = 's'.repeat(40)
  const env = { ...process.env, YUIBOOK_DATA: data, YUIBOOK_URL: URL_HERE, YUIBOOK_SECRET: secret }
  const cli = (...args: string[]) => promisify(execFile)(process.execPath, [fileURLToPath(new URL('./cli.ts', import.meta.url)), ...args], { env })
  const copy = openDb(file)
  try {
    copy.exec("INSERT INTO app_approvals(account,app,request) VALUES('pending','a','query')")
    const status = JSON.parse((await cli('storage')).stdout)
    expect(status.available).toBeGreaterThan(0)
    expect(status.database).toBeGreaterThan(0)
    expect(copy.prepare('SELECT 1 FROM app_approvals').get()).toBeTruthy()
    expect(epochOf(copy)).toBe(oldEpoch)
  } finally {
    copy.close()
  }
  await cli('prepare-restored-copy', '--invalidate-credentials')
  const db = openDb(file)
  try {
    const made = await createApp(db, { url: URL_HERE, secret, data, space: 1024 ** 3, behindProxy: true, appSites: [], trustedOrigins: [] })
    const fresh = new Device({ ...server, db, ...made })
    expect(epochOf(db)).not.toBe(oldEpoch)
    for (const table of ['app_tickets', 'oauthConsent', 'app_approvals', 'session', 'links']) expect(db.prepare('SELECT 1 FROM ' + table).get()).toBeUndefined()
    expect((await fresh.signIn('admin@example.com')).status).not.toBe(200)
    expect((await fresh.useLink(oldLink, 'user@example.com')).status).toBe(410)
    expect((await fresh.useLink(codeOf(made.accounts.resetLink({ email: 'admin@example.com' })), undefined, 'a safe new password')).status).toBe(200)
    expect((await fresh.account()).admin).toBe(true)
  } finally {
    db.close()
  }
}, 45000)

describe('用邀请链接注册', () => {
  test('命令行在已有数据库上生成管理员邀请，退出时没有授权初始化错误', async () => {
    mkdirSync(server.data)
    await server.db.backup(join(server.data, 'yuibook.db'))
    const env = { ...process.env, YUIBOOK_DATA: server.data, YUIBOOK_URL: URL_HERE, YUIBOOK_SECRET: 's'.repeat(40) }
    const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [cli, 'invite', '--admin'], { env })
    expect(stdout).toContain(`${URL_HERE}/link#`)
    expect(stderr).not.toContain('ERROR')
  }, 15_000)
  test('注册好就登录了；邮箱不分大小写；不是管理员', async () => {
    const yui = new Device(server)
    expect((await yui.send('POST', '/api/links/check', { code: invite() })).body).toEqual({ kind: 'invite' })
    const { status, body } = await yui.useLink(invite(), ' Yui@Example.com ')
    expect(status).toBe(200)
    expect(body.user.email).toBe('yui@example.com')
    expect(await yui.account()).toMatchObject({ email: 'yui@example.com', admin: false, devices: [{ kind: 'ipad', current: true }] })
  })
  test('一个链接只能用一次，两个人同时用也只有一个成', async () => {
    const code = invite()
    const replies = await Promise.all(['a', 'b', 'c'].map((n) => new Device(server).useLink(code, `${n}@example.com`)))
    expect(replies.map((r) => r.status).sort()).toEqual([200, 410, 410])
    expect(users()).toBe(1)
    expect((await new Device(server).send('POST', '/api/links/check', { code })).body).toEqual({ problem: 'link' })
  })
  test('过了 7 天不能用；乱写的不能用', async () => {
    const code = invite()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * DAY + 1 })
    expect((await new Device(server).useLink(code, 'a@example.com')).body).toEqual({ problem: 'link' })
    expect((await new Device(server).useLink('nothing', 'a@example.com')).status).toBe(410)
    expect(users()).toBe(0)
  })
  test('邮箱已经有账号：说明白，链接还能用；密码太短、邮箱不对的不收', async () => {
    await joined(server, 'yui@example.com')
    const code = invite()
    const other = new Device(server)
    expect((await other.useLink(code, 'YUI@example.com')).body).toEqual({ problem: 'taken' })
    expect((await other.useLink(code, 'b@example.com', 'short')).body).toEqual({ problem: 'badRequest' })
    expect((await other.useLink(code, 'not an email')).body).toEqual({ problem: 'badRequest' })
    expect((await other.useLink(code)).body).toEqual({ problem: 'badRequest' })
    expect((await other.useLink(code, 'b@example.com')).status).toBe(200)
  })
  test('两个链接同时注册同一个邮箱，只有一个成，另一个链接还能用', async () => {
    const codes = [invite(), invite()]
    const replies = await Promise.all(codes.map((code) => new Device(server).useLink(code, 'same@example.com')))
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
    expect(users()).toBe(1)
    const left = codes[replies.findIndex((r) => r.status === 409)] as string
    expect((await new Device(server).useLink(left, 'next@example.com')).status).toBe(200)
  })
  test('注册写到一半出错，账号和链接一起回滚，不靠再写一次来补救', async () => {
    const code = invite()
    server.db.exec(`
      CREATE TEMP TRIGGER credentialFailed BEFORE INSERT ON account BEGIN SELECT RAISE(ABORT, 'credential failed'); END;
      CREATE TEMP TRIGGER cleanupFailed BEFORE DELETE ON user BEGIN SELECT RAISE(ABORT, 'cleanup failed'); END;
    `)
    await expect(server.accounts.useLink(code, 'yui@example.com', PASSWORD)).rejects.toThrow()
    expect(users()).toBe(0)
    server.db.exec('DROP TRIGGER credentialFailed; DROP TRIGGER cleanupFailed')
    expect((await new Device(server).useLink(code, 'yui@example.com')).status).toBe(200)
  })
  test('没有链接就注册不了；用不到的接口都没有开', async () => {
    const yui = new Device(server)
    for (const path of ['sign-up/email', 'request-password-reset', 'reset-password', 'update-user', 'change-email', 'delete-user', 'link-social', 'sign-in/social']) expect((await yui.send('POST', `/api/auth/${path}`, { email: 'a@example.com', password: PASSWORD, name: 'a' })).status, path).toBe(404)
    expect(users()).toBe(0)
  })
  test('数据库里没有链接本身，也没有密码', async () => {
    const code = invite()
    await joined(server, 'yui@example.com')
    const all = JSON.stringify(['links', 'user', 'session', 'account'].map((t) => server.db.prepare(`SELECT * FROM ${t}`).all()))
    expect(all).not.toContain(code)
    expect(all).not.toContain(PASSWORD)
  })
})

describe('登录和退出', () => {
  test('密码不对、没有这个邮箱，回答一样', async () => {
    await joined(server, 'yui@example.com')
    const [a, b] = [await new Device(server).signIn('yui@example.com', 'wrong password'), await new Device(server).signIn('nobody@example.com')]
    expect([a.status, b.status]).toEqual([401, 401])
    expect([a.body, b.body]).toEqual([{ problem: 'wrong' }, { problem: 'wrong' }])
  })
  test('同一个地方 10 秒里最多试 3 次，别处不受影响', async () => {
    await joined(server, 'yui@example.com')
    const bad = new Device(server)
    const tries = []
    for (let i = 0; i < 5; i++) tries.push((await bad.signIn('yui@example.com', 'wrong password')).status)
    expect(tries).toEqual([401, 401, 401, 429, 429])
    expect((await bad.signIn('yui@example.com')).body).toEqual({ problem: 'tooFast' })
    expect((await new Device(server).signIn('yui@example.com')).status).toBe(200)
  })
  test('自己写的来源地址骗不过次数限制', async () => {
    const bad = new Device(server)
    const tries = []
    for (let i = 0; i < 4; i++) tries.push((await bad.send('POST', '/api/auth/sign-in/email', { email: 'a@example.com', password: PASSWORD }, { 'x-yuibook-ip': `1.1.1.${i}`, 'x-forwarded-for': `1.1.1.${i}, ${bad.ip}` })).status)
    expect(tries).toEqual([401, 401, 401, 429])
  })
  test('两台设备都看得到；让一台退出，它马上用不了，这台还在', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const pc = new Device(server, 'windows')
    await pc.signIn('yui@example.com')
    const { devices } = await pc.account()
    expect(devices.map((d) => [d.kind, d.current])).toEqual([
      ['windows', true],
      ['ipad', false],
    ])
    expect((await pc.send('DELETE', `/api/account/devices/${devices[1]?.id}`)).status).toBe(204)
    expect((await ipad.send('GET', '/api/account')).body).toEqual({ problem: 'signedOut' })
    expect((await pc.account()).devices).toHaveLength(1)
  })
  test('退出以后，留着旧的 Cookie 也没有用', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const old = new Map(ipad.cookies)
    await ipad.send('POST', '/api/auth/sign-out', {})
    expect(ipad.cookies.size).toBe(0)
    ipad.cookies = old
    expect((await ipad.send('GET', '/api/account')).status).toBe(401)
  })
  test('在用就一直登录着，90 天没有用才要重新登录', async () => {
    const start = Date.now()
    const ipad = await joined(server, 'yui@example.com')
    const at = async (days: number) => {
      vi.useFakeTimers({ toFake: ['Date'], now: start + days * DAY })
      return (await ipad.send('GET', '/api/account')).status
    }
    expect(await at(60)).toBe(200)
    expect(await at(140)).toBe(200)
    expect(await at(231)).toBe(401)
  })
  test('认不出的设备写成别的；什么时候用过会跟着变', async () => {
    const start = Date.now()
    const device = await joined(server, 'yui@example.com', { kind: '<b>x</b>' })
    expect((await device.account()).devices[0]?.kind).toBe('other')
    vi.useFakeTimers({ toFake: ['Date'], now: start + 3600_000 })
    expect((await device.account()).devices[0]?.seenAt).toBe(start + 3600_000)
  })
  test('这一页以为是另一个账号时，不给', async () => {
    const yui = await joined(server, 'yui@example.com')
    const other = await (await joined(server, 'b@example.com')).account()
    expect((await yui.send('GET', '/api/account', undefined, { 'x-yuibook-account': other.id })).body).toEqual({ problem: 'otherAccount' })
  })
})

describe('密码', () => {
  test('改密码要先写对现在的；改完别的设备都退出，这台还在', async () => {
    const ipad = await joined(server, 'yui@example.com')
    const pc = new Device(server, 'windows')
    await pc.signIn('yui@example.com')
    const change = (currentPassword: string) => pc.send('POST', '/api/auth/change-password', { currentPassword, newPassword: 'another long one', revokeOtherSessions: true })
    expect((await change('wrong password')).body).toEqual({ problem: 'wrong' })
    expect((await new Device(server).send('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'another long one' })).body).toEqual({ problem: 'signedOut' })
    expect((await ipad.send('GET', '/api/account')).status).toBe(200)
    expect((await change(PASSWORD)).status).toBe(200)
    expect((await pc.account()).devices).toHaveLength(1)
    expect((await ipad.send('GET', '/api/account')).status).toBe(401)
    expect((await new Device(server).signIn('yui@example.com')).status).toBe(401)
    expect((await new Device(server).signIn('yui@example.com', 'another long one')).status).toBe(200)
  })
  test('管理员生成重设的链接：写明是谁，用完所有设备都退出，只能用最新的一个', async () => {
    const admin = await joined(server, 'admin@example.com', { admin: true })
    const yui = await joined(server, 'yui@example.com')
    const { id } = await yui.account()
    const link = async () => codeOf((await admin.send('POST', `/api/people/${id}/reset`)).body)
    const [old, code] = [await link(), await link()]
    const fresh = new Device(server)
    expect((await fresh.send('POST', '/api/links/check', { code: old })).status).toBe(410)
    expect((await fresh.send('POST', '/api/links/check', { code })).body).toEqual({ kind: 'reset', email: 'yui@example.com' })
    expect((await fresh.useLink(code, undefined, 'a brand new one')).body.user.email).toBe('yui@example.com')
    expect((await yui.send('GET', '/api/account')).status).toBe(401)
    expect((await fresh.account()).id).toBe(id)
    expect((await fresh.useLink(code, undefined, 'and once more')).status).toBe(410)
  })
  test('重设的链接只管一天', async () => {
    await joined(server, 'yui@example.com')
    const code = codeOf(server.accounts.resetLink({ email: 'YUI@example.com' }))
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + DAY + 1 })
    expect((await new Device(server).useLink(code)).status).toBe(410)
  })
  test('重设密码时清理设备失败，原密码、设备和链接还有效', async () => {
    const email = 'yui@example.com'
    const yui = await joined(server, email)
    const code = codeOf(server.accounts.resetLink({ email }))
    server.db.exec("CREATE TEMP TRIGGER sessionFailed BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'session failed'); END")
    await expect(server.accounts.useLink(code, undefined, 'a brand new one')).rejects.toThrow()
    server.db.exec('DROP TRIGGER sessionFailed')
    expect((await yui.account()).email).toBe(email)
    expect((await new Device(server).signIn(email)).status).toBe(200)
    expect((await new Device(server).useLink(code, undefined, 'a brand new one')).status).toBe(200)
    expect((await yui.send('GET', '/api/account')).status).toBe(401)
  })
  test('生成新重设链接失败时，旧链接仍能用', async () => {
    const email = 'yui@example.com'
    await joined(server, email)
    const code = codeOf(server.accounts.resetLink({ email }))
    server.db.exec("CREATE TEMP TRIGGER linkFailed BEFORE INSERT ON links BEGIN SELECT RAISE(ABORT, 'link failed'); END")
    expect(() => server.accounts.resetLink({ email })).toThrow('link failed')
    server.db.exec('DROP TRIGGER linkFailed')
    expect((await new Device(server).useLink(code, undefined, 'a brand new one')).status).toBe(200)
  })
})

describe('管理员', () => {
  test('能生成、收回邀请，看得到有谁', async () => {
    const admin = await joined(server, 'admin@example.com', { admin: true })
    const { body } = await admin.send('POST', '/api/invites')
    expect(body.url).toMatch(/^https:\/\/yui\.test\/link#.{32}$/)
    const list = (await admin.send('GET', '/api/people')).body
    expect(list).toMatchObject({ people: [{ email: 'admin@example.com', admin: true }], invites: [{ id: body.id, expiresAt: body.expiresAt }] })
    expect((await admin.send('DELETE', `/api/invites/${list.invites[0].id}`)).status).toBe(204)
    expect((await new Device(server).useLink(codeOf(body), 'b@example.com')).status).toBe(410)
  })
  test('不是管理员的、没有登录的，都做不了；也不能让别人的设备退出', async () => {
    const admin = await joined(server, 'admin@example.com', { admin: true })
    const { id, devices } = await admin.account()
    const paths = [
      ['GET', '/api/people'],
      ['POST', `/api/people/${id}/reset`],
      ['POST', '/api/invites'],
      ['DELETE', '/api/invites/x'],
    ] as const
    const yui = await joined(server, 'yui@example.com')
    for (const [method, path] of paths) {
      expect((await yui.send(method, path)).body, path).toEqual({ problem: 'notAdmin' })
      expect((await new Device(server).send(method, path)).body, path).toEqual({ problem: 'signedOut' })
    }
    expect((await yui.send('DELETE', `/api/account/devices/${devices[0]?.id}`)).status).toBe(404)
    expect((await admin.send('GET', '/api/account')).status).toBe(200)
  })
})

describe('别的网站', () => {
  test('来源不对、没有写来源的，一律不做', async () => {
    const admin = await joined(server, 'admin@example.com', { admin: true })
    for (const origin of ['https://evil.test', 'null', '', `${URL_HERE}.evil.test`]) {
      expect((await admin.send('POST', '/api/invites', undefined, { origin })).status, origin).toBe(400)
      expect((await admin.send('POST', '/api/auth/sign-out', {}, { origin })).status, origin).toBe(400)
    }
    expect((await admin.send('GET', '/api/people')).body.invites).toEqual([])
  })
  test('不能被嵌进别的网页，不留在缓存里；太大的不收', async () => {
    const yui = await joined(server, 'yui@example.com')
    const { headers } = await yui.send('GET', '/api/account')
    expect(headers.get('x-frame-options')).toBe('DENY')
    expect(headers.get('cache-control')).toBe('no-store')
    expect((await yui.send('POST', '/api/links/check', { code: 'x'.repeat(70_000) })).status).toBe(400)
    expect((await yui.send('GET', '/api/nothing')).body).toEqual({ problem: 'notFound' })
  })
  test('Cookie 脚本读不到，只走 https', async () => {
    const { headers } = await new Device(server).useLink(invite(), 'yui@example.com')
    const cookie = headers.getSetCookie().find((c) => c.includes('session_token')) ?? ''
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Max-Age=7776000/i)
  })
})
