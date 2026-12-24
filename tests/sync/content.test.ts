import 'fake-indexeddb/auto'
import { fileSaved, filesDropped, filesPulled, PART, rowsPulled, rowsPushed, shelvesChanged } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Device, joined, type Server, startServer } from '../../apps/server/src/testing/device.ts'
import { Files } from '../../apps/web/src/data/content/files.ts'
import { type AnswerRow, createExplainTable, type ExplainRow, explainKey } from '../../apps/web/src/data/explains/index.ts'
import { createSoundTable, type SoundRow } from '../../apps/web/src/data/sounds/index.ts'
import { createCloudTable } from '../../apps/web/src/data/sync/cloudTable.ts'
import { createFileSync, type FilesPorts, type FilesRemote, type Transfer } from '../../apps/web/src/data/sync/files.ts'
import { rowKinds } from '../../apps/web/src/data/sync/kinds.ts'
import { createRowSync } from '../../apps/web/src/data/sync/rows.ts'
import { ServerTrouble } from '../../apps/web/src/data/sync/server.ts'
import { createLedger, Usage } from '../../apps/web/src/data/usage/index.ts'

/** 真的服务器、真的接口、真的本机数据库：解释、问答、朗读、用量和文件在两台设备之间 */
let server: Server
let count = 0
const closing: (() => void)[] = []
beforeEach(async () => {
  server = await startServer()
})
afterEach(() => {
  for (const close of closing.splice(0)) close()
  server.close()
})
const EMAIL = 'yui@example.com'
const BOOK = 'b1'

async function open(who: Device, name = `content${++count}`, ports: Partial<FilesPorts> = {}) {
  let online = true
  /** 传了、取了几段。0 就是没有白传 */
  const moved = { up: 0, down: 0 }
  const reach = async (method: string, path: string, body?: string | Uint8Array<ArrayBuffer>, type = 'application/json') => {
    if (!online) throw new ServerTrouble('offline')
    const reply = await who.ask(method, path, body, body === undefined ? {} : { 'content-type': type })
    if (!reply.ok) throw new ServerTrouble((await reply.json()).problem)
    return reply
  }
  const json = async (method: string, path: string, body?: unknown) => (await reach(method, path, body === undefined ? undefined : JSON.stringify(body))).json()
  const from = (epoch: string | null, more: Record<string, string | number>) => new URLSearchParams({ ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, `${v}`])), ...(epoch && { epoch }) })
  const remote: FilesRemote = {
    pull: async (epoch, after) => filesPulled.parse(await json('GET', `/api/files?${from(epoch, { after })}`)),
    save: async (file) => fileSaved.parse(await json('POST', '/api/files/save', file)),
    drop: async (epoch, files) => filesDropped.parse(await json('POST', '/api/files/drop', { epoch, files })),
    putPart: (hash, bytes) => {
      moved.up++
      return reach('PUT', `/api/files/parts/${hash}`, bytes, 'application/octet-stream')
    },
    getPart: async (hash) => {
      moved.down++
      return new Uint8Array(await (await reach('GET', `/api/files/parts/${hash}`)).arrayBuffer())
    },
  }
  const content = new Files(name, { fromServer: true })
  const usage = new Usage(`${name}-usage`, { fromServer: true })
  const table = createCloudTable(`${name}-cloud`)
  const arrived: string[] = []
  const rows = createRowSync(
    rowKinds(content, usage, await table.device()),
    table,
    {
      changed: async (epoch, after) => shelvesChanged.parse(await json('GET', `/api/rows/changed?${from(epoch, { after })}`)),
      pull: async (epoch, shelf, after) => rowsPulled.parse(await json('GET', `/api/rows?${from(epoch, { shelf, after })}`)),
      push: async (epoch, shelf, list) => rowsPushed.parse(await json('POST', '/api/rows/push', { epoch, shelf, rows: list })),
    },
    (kind, put, gone) => arrived.push(...put.map((r) => `${kind} ${r.key ?? r.id}`), ...gone.map((k) => `${kind} -${k}`)),
  )
  const files = createFileSync(content, table, remote, { isLive: () => true, isUsed: () => false, keepsMine: async () => false, onArrive: (paths) => void arrived.push(...paths), onChange: () => undefined, ...ports })
  /** 应用平时用的那几样，和同步用的不是同一个连接 */
  const app = new Files(name)
  closing.push(() => {
    for (const d of [content, usage, table, app]) d.close()
  })
  return {
    who,
    name,
    app,
    moved,
    arrived,
    rows,
    files,
    explains: createExplainTable(name),
    sounds: createSoundTable(name),
    ledger: createLedger(`${name}-usage`, () => new Date(2026, 11, 24).getTime()),
    offline: (off: boolean) => {
      online = !off
    },
    async meet(pull = true) {
      await rows.run(pull)
      await files.run(pull)
      await files.pushSmall()
    },
    waiting: async () => [...(await app.unsent.toArray()), ...(await usage.unsent.toArray())].map((u) => u.id).sort(),
    read: async (path: string) => (await app.files.get(path))?.data,
  }
}
type App = Awaited<ReturnType<typeof open>>
async function two(ports?: Partial<FilesPorts>) {
  const ipad = await open(await joined(server, EMAIL), undefined, ports)
  const phone = new Device(server, 'iphone')
  await phone.signIn(EMAIL)
  return [ipad, await open(phone, undefined, ports)] as const
}
const explain = (n: number, more: Partial<ExplainRow> = {}): ExplainRow => {
  const s = { id: `c001-000${n}`, text: `第${n}句` }
  return { key: explainKey(BOOK, 'zh-Hans', s), bookId: BOOK, native: 'zh-Hans', sentenceId: s.id, text: s.text, translation: '译', structure: '', words: [], phrases: [], grammar: [], model: 'm', prompt: 1, flex: false, cost: 0.01, madeAt: 100 + n, ...more }
}
const answer = (key: string, more: Partial<AnswerRow> = {}): AnswerRow => ({ key, result: null, talks: [], model: 'm', cost: 0, madeAt: 1, ...more })
const sound = (n: number, more: Partial<SoundRow> = {}): SoundRow => ({ key: `s/${BOOK}/Kore/c001-000${n}`, lang: 'ja', voice: 'Kore', model: 'm', text: `第${n}句`, file: `books/${BOOK}/speech/Kore/c001-000${n}-1.mp3`, from: 0, to: 1, input: 1, output: 1, cost: 0.1, uses: 1, madeAt: 100, ...more })
const mp3 = (fill: number, seconds = 1) => new Uint8Array(8000 * seconds).fill(fill)
const words = (d: App) => d.explains.under('')

describe('解释、问答、朗读、用量', () => {
  test('没登录时做的，第一次同步全部交上去；别的设备打开那本书时才拿解释和朗读', async () => {
    const [ipad, phone] = await two()
    await ipad.explains.put([explain(1), explain(2)])
    await ipad.explains.putAnswers([answer('q/zh-Hans/雨')])
    await ipad.sounds.put(sound(1), mp3(1))
    await ipad.sounds.put(sound(2, { key: 'w/ja/Kore/雨/', file: 'words/x-1.mp3' }), mp3(2))
    await ipad.ledger.add({ use: 'text', model: 'm', bookId: BOOK }, { requests: 1, cost: 0.5 })
    // 以前的版本存的，没有写着要交
    await ipad.app.unsent.clear()
    await ipad.meet()
    expect(await ipad.waiting()).toEqual([])
    await phone.meet()
    expect(await phone.explains.answers('')).toMatchObject([{ key: 'q/zh-Hans/雨' }])
    expect(await phone.sounds.under('')).toMatchObject([{ key: 'w/ja/Kore/雨/' }])
    expect(await words(phone)).toEqual([])
    await phone.rows.watch(BOOK)
    expect(await words(phone)).toEqual([explain(1), explain(2)])
    expect(await phone.sounds.under(`s/${BOOK}`)).toEqual([sound(1)])
    expect(phone.arrived).toContain(`explains ${explain(1).key}`)
    // 拿来的不算自己改的
    expect(await phone.waiting()).toEqual([])
  })
  test('两台设备的用量加在一起，不会互相盖掉，也不会越加越多', async () => {
    const [ipad, phone] = await two()
    const what = { use: 'text', model: 'm', bookId: BOOK } as const
    await ipad.ledger.add(what, { requests: 1, cost: 1 })
    await phone.ledger.add(what, { requests: 2, cost: 2 })
    for (let i = 0; i < 2; i++) for (const d of [ipad, phone]) await d.meet()
    await phone.ledger.add(what, { requests: 1, cost: 4 })
    for (let i = 0; i < 2; i++) for (const d of [ipad, phone]) await d.meet()
    for (const d of [ipad, phone]) {
      const rows = await d.ledger.since('2026-12-01')
      expect(rows.reduce((sum, r) => sum + r.cost, 0)).toBe(7)
      expect(rows).toHaveLength(2)
    }
  })
  test('打开着的书，那边又解释了一句，这边跟着有；重新解释的用新的', async () => {
    const [ipad, phone] = await two()
    await ipad.explains.put([explain(1)])
    await ipad.meet()
    await phone.meet()
    await phone.rows.watch(BOOK)
    await ipad.explains.put([explain(1, { translation: '新的', madeAt: 999 }), explain(2)])
    await ipad.meet()
    await phone.meet()
    expect((await words(phone)).map((r) => r.translation)).toEqual(['新的', '译'])
  })
  test('离线时两边都解释了同一句，留后做的；两边都接着问过，都留着', async () => {
    const [ipad, phone] = await two()
    await ipad.explains.put([explain(1, { translation: '早', madeAt: 1 })])
    await phone.explains.put([explain(1, { translation: '晚', madeAt: 2 })])
    const talk = (question: string) => ({ question, answer: '答' })
    await ipad.explains.putAnswers([answer('t/雨', { talks: [talk('甲')] })])
    await phone.explains.putAnswers([answer('t/雨', { talks: [talk('乙')] })])
    for (let i = 0; i < 2; i++) for (const d of [phone, ipad]) await d.meet()
    for (const d of [ipad, phone]) {
      await d.rows.watch(BOOK)
      expect(await words(d)).toMatchObject([{ translation: '晚' }])
      expect((await d.explains.answer('t/雨'))?.talks.map((x) => x.question).sort()).toEqual(['乙', '甲'].sort())
      expect(await d.waiting()).toEqual([])
    }
    expect(await ipad.explains.answer('t/雨')).toEqual(await phone.explains.answer('t/雨'))
  })
  test('一台删掉的，另一台也没有了；那边正好又改过的留着', async () => {
    const [ipad, phone] = await two()
    await ipad.explains.putAnswers([answer('a'), answer('b')])
    await ipad.meet()
    await phone.meet()
    await ipad.explains.removeAnswers()
    await phone.explains.changeAnswer('b', () => ({ talks: [{ question: '还问', answer: '答' }] }), answer('b'))
    await ipad.meet()
    await phone.meet()
    await ipad.meet()
    for (const d of [ipad, phone]) expect((await d.explains.answers('')).map((r) => r.key)).toEqual(['b'])
  })
  test('一章的声音接成一个文件以后，另一台换过来，旧的一句句的不留', async () => {
    const [ipad, phone] = await two()
    await ipad.sounds.put(sound(1), mp3(1))
    await ipad.sounds.put(sound(2), mp3(2))
    await ipad.meet()
    await phone.meet()
    await phone.rows.watch(BOOK)
    await phone.files.need(phone.files.under(''))
    const joinedFile = `books/${BOOK}/speech/Kore/c001-9.mp3`
    await ipad.sounds.join([sound(1).key, sound(2).key], joinedFile)
    await ipad.meet()
    await phone.meet()
    await phone.meet()
    expect((await phone.sounds.under(`s/${BOOK}`)).map((r) => [r.file, r.from, r.to])).toEqual([
      [joinedFile, 0, 1],
      [joinedFile, 1, 2],
    ])
    expect(await phone.app.files.toCollection().primaryKeys()).toEqual([])
    expect(phone.files.under('')).toEqual([joinedFile])
    expect([...ipad.files.all()].filter((e) => e.file).map((e) => e.path)).toEqual([joinedFile])
  })
  test('服务器从旧的备份恢复：后来做的不丢', async () => {
    const [ipad, phone] = await two()
    await ipad.explains.put([explain(1)])
    await ipad.meet()
    await phone.meet()
    await phone.rows.watch(BOOK)
    server.db.prepare('DELETE FROM rows').run()
    server.db.prepare("UPDATE facts SET value = 'again' WHERE name = 'epoch'").run()
    await phone.explains.put([explain(2)])
    await phone.meet()
    await ipad.meet()
    await ipad.rows.watch(BOOK)
    for (const d of [ipad, phone]) expect(await words(d)).toHaveLength(2)
  })
  test('断网时照样能做，连上再交；一次很多也交得完', async () => {
    const [ipad, phone] = await two()
    await ipad.meet()
    ipad.offline(true)
    await ipad.explains.putAnswers(Array.from({ length: 450 }, (_, i) => answer(`q/${i}`)))
    await expect(ipad.meet()).rejects.toThrow('offline')
    expect(await ipad.waiting()).toHaveLength(450)
    ipad.offline(false)
    await ipad.meet()
    await phone.meet()
    expect(await phone.explains.answers('')).toHaveLength(450)
  })
})

const at = (path: string) => `books/${BOOK}/${path}`
const outline = (more = {}) => ({ version: 1, chapters: [], pictures: true, ...more })
const noise = (size: number, by = 7) => new Uint8Array(size).map((_, i) => (i * by + (i >> 11) + (i >> 22) * 5) & 255)
/** 一直做到完。stopAfter 是做几份以后就关掉 */
async function finish(transfer: Transfer, stopAfter = Number.POSITIVE_INFINITY) {
  const steps: { done: number; total: number }[] = []
  for (let n = 0; n < stopAfter; n++) {
    const step = await transfer.step()
    if (!step) break
    steps.push(step)
  }
  transfer.close()
  return steps
}

describe('文件', () => {
  test('书的每一种文件都交，查过的图片、单词的声音也交；别的设备拿到的一模一样', async () => {
    const [ipad, phone] = await two()
    const jpg = new Blob([noise(900)], { type: 'image/jpeg' })
    const all: Record<string, unknown> = {
      [at('outline.json')]: outline(),
      [at('text/c001.json')]: { chapter: 'c001', text: '雨が降る。' },
      [at('find/c001.json')]: { texts: ['雨が降る。'] },
      [at('names.zh-Hans.json')]: { 雪乃: '雪乃' },
      [at('timing/user-1/c001.json')]: { starts: {} },
      [at('heard/user-1/0001.json')]: { words: [] },
      [at('asked/user-1/k.json')]: { here: true },
      'answers/picture': 'data:image/png;base64,AAAA',
    }
    await ipad.app.files.bulkPut(Object.entries(all).map(([path, data]) => ({ path, data })))
    await ipad.app.files.put({ path: at('assets/001.jpg'), data: jpg })
    await ipad.app.files.put({ path: at('source'), data: new Blob(['epub']) })
    await ipad.app.files.put({ path: at('lyrics/user-1.lrc'), data: new Blob(['[00:01]雨'], { type: 'text/plain' }) })
    await ipad.app.files.put({ path: 'words/w-1.mp3', data: mp3(3).buffer, type: 'audio/mpeg' })
    await ipad.meet()
    expect(await ipad.waiting()).toEqual([])
    await phone.meet()
    // 先只知道有哪些，用到才拿
    expect(phone.moved.down).toBe(0)
    const paths = await ipad.app.files.toCollection().primaryKeys()
    expect(phone.files.under('').sort()).toEqual(paths.sort())
    await phone.files.need(paths)
    for (const [path, data] of Object.entries(all)) expect(await phone.read(path), path).toEqual(data)
    const picture = await phone.app.files.get(at('assets/001.jpg'))
    expect([picture?.type, new Uint8Array(picture?.data as ArrayBuffer)]).toEqual(['image/jpeg', noise(900)])
    expect(new Uint8Array((await phone.sounds.sound('words/w-1.mp3').then((b) => b?.arrayBuffer())) as ArrayBuffer)).toEqual(mp3(3))
    expect(phone.files.under('')).toEqual([])
    expect(await phone.waiting()).toEqual([])
  })
  test('没有导入完的书，目录先不交；导入完才交', async () => {
    const [ipad] = await two()
    await ipad.app.files.put({ path: at('outline.json'), data: outline({ pictures: false }) })
    await ipad.app.files.put({ path: at('text/c001.json'), data: { n: 1 } })
    await ipad.meet()
    expect([...ipad.files.all()].map((e) => e.path)).toEqual([at('text/c001.json')])
    await ipad.app.files.put({ path: at('outline.json'), data: outline() })
    await ipad.meet(false)
    expect(ipad.files.find(at('outline.json'))?.file).toBeTruthy()
  })
  test('录音一段一段传，关掉以后接着没有的传；下载也一样', async () => {
    const [ipad, phone] = await two()
    const bytes = noise(PART * 4 + 321)
    await ipad.app.files.put({ path: at('audio/user-1'), data: new Blob([bytes], { type: 'audio/x-m4b' }) })
    await ipad.meet()
    // 大的不悄悄传，等着排队
    expect(ipad.moved.up).toBe(0)
    expect([...(ipad.files.big().get(BOOK) ?? [])]).toEqual([[at('audio/user-1'), bytes.length]])
    const first = await finish(ipad.files.upload(BOOK), 2)
    expect(first.at(-1)).toEqual({ done: PART * 2, total: bytes.length })
    // 重新打开应用
    const again = await open(ipad.who, ipad.name)
    await again.meet()
    const steps = await finish(again.files.upload(BOOK))
    expect(steps.at(-1)).toEqual({ done: bytes.length, total: bytes.length })
    expect(ipad.moved.up + again.moved.up).toBe(5)
    expect(await again.waiting()).toEqual([])

    await phone.meet()
    await finish(phone.files.download(BOOK), 1)
    expect(await phone.app.pieces.count()).toBe(2)
    const back = await open(phone.who, phone.name)
    await back.meet()
    const got = await finish(back.files.download(BOOK))
    expect(got.at(-1)).toEqual({ done: bytes.length, total: bytes.length })
    expect(phone.moved.down + back.moved.down).toBe(5)
    const blob = (await back.read(at('audio/user-1'))) as Blob
    expect([blob.type, blob.size]).toEqual(['audio/x-m4b', bytes.length])
    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true)
    expect(await back.app.pieces.count()).toBe(0)
  })
  test('录音没有写格式的，按名字或开头几个字节认出来', async () => {
    const [ipad] = await two()
    const m4b = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypM4B '), 0, 0])
    await ipad.app.files.put({ path: at('audio/user-1'), data: new Blob([m4b]) })
    await ipad.meet()
    expect(ipad.files.find(at('audio/user-1'))?.file?.type).toBe('audio/mp4')
  })
  test('两台都有同一本书：一样的不再传；不一样的用先传上去的，说好留自己的除外', async () => {
    const mineFirst = { keepsMine: async (path: string) => path.includes('/timing/') }
    const [ipad, phone] = await two(mineFirst)
    for (const [d, who] of [
      [ipad, 'iPad'],
      [phone, '手机'],
    ] as const) {
      await d.app.files.put({ path: at('text/c001.json'), data: { same: true } })
      await d.app.files.put({ path: at('text/c002.json'), data: { who } })
      await d.app.files.put({ path: at('timing/user-1/c001.json'), data: { who } })
    }
    await ipad.meet()
    await phone.meet()
    expect(phone.moved.up).toBe(1)
    expect(await phone.read(at('text/c002.json'))).toEqual({ who: 'iPad' })
    expect(await phone.read(at('timing/user-1/c001.json'))).toEqual({ who: '手机' })
    expect(phone.arrived).toContain(at('text/c002.json'))
    await ipad.meet()
    // 那边换过的，手上有旧的就换成新的
    expect(await ipad.read(at('timing/user-1/c001.json'))).toEqual({ who: '手机' })
    for (const d of [ipad, phone]) expect(await d.waiting()).toEqual([])
  })
  test('别处删了，手上的也删；这里还在用的不删，再传一遍', async () => {
    const [ipad] = await two()
    const phone = await open(ipad.who, undefined, { isUsed: (path) => path.endsWith('used') })
    await ipad.app.files.bulkPut([
      { path: at('audio/used'), data: new Blob(['a']) },
      { path: at('audio/old'), data: new Blob(['b']) },
    ])
    await ipad.meet()
    await phone.meet()
    await phone.files.need(phone.files.under(''))
    await ipad.app.files.bulkDelete([at('audio/used'), at('audio/old')])
    await ipad.meet()
    await phone.meet()
    expect(await phone.app.files.toCollection().primaryKeys()).toEqual([at('audio/used')])
    expect(phone.arrived.filter((x) => x === at('audio/old'))).toHaveLength(2)
    await ipad.meet()
    expect(ipad.files.under('')).toEqual([at('audio/used')])
  })
  test('彻底删掉一本书：云端、本机、下载了一半的都没有了', async () => {
    const [ipad, phone] = await two()
    await ipad.app.files.put({ path: at('outline.json'), data: outline() })
    await ipad.app.files.put({ path: 'books/b2/outline.json', data: outline() })
    await ipad.meet()
    await phone.meet()
    await phone.files.need([at('outline.json')])
    await ipad.files.forget(BOOK)
    await ipad.meet()
    await phone.meet()
    expect(await phone.app.files.count()).toBe(0)
    expect(phone.files.under('')).toEqual(['books/b2/outline.json'])
    expect(await ipad.app.files.toCollection().primaryKeys()).toEqual(['books/b2/outline.json'])
  })
  test('服务器从旧的备份恢复，文件丢了一些：手上有的补回去', async () => {
    const [ipad] = await two()
    await ipad.app.files.put({ path: at('text/c001.json'), data: { n: 1 } })
    await ipad.app.files.put({ path: at('text/c002.json'), data: { n: 2 } })
    await ipad.meet()
    server.db.prepare("DELETE FROM files WHERE path LIKE '%c002%'").run()
    server.db.prepare('DELETE FROM parts').run()
    server.db.prepare("UPDATE facts SET value = 'again' WHERE name = 'epoch'").run()
    await ipad.meet()
    const other = new Device(server, 'iphone')
    await other.signIn(EMAIL)
    const phone = await open(other)
    await phone.meet()
    await phone.files.need(phone.files.under(''))
    expect([await phone.read(at('text/c001.json')), await phone.read(at('text/c002.json'))]).toEqual([{ n: 1 }, { n: 2 }])
  })
})
