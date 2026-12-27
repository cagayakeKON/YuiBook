import 'fake-indexeddb/auto'
import { fileSaved, filesDropped, filesPulled, PART, rowsPulled, rowsPushed, shelvesChanged, tokenHashOf } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { Device, joined, type Server, startServer } from '../../apps/server/src/testing/device.ts'
import { createCleanup } from '../../apps/web/src/data/commands/cleanup.ts'
import { connectCloud } from '../../apps/web/src/data/content/cloud.ts'
import { Files } from '../../apps/web/src/data/content/files.ts'
import { type AnswerRow, createExplainTable, type ExplainRow, explainKey } from '../../apps/web/src/data/explains/index.ts'
import { createSoundTable, type SoundRow } from '../../apps/web/src/data/sounds/index.ts'
import { createDataStore } from '../../apps/web/src/data/store.ts'
import { createCloudTable } from '../../apps/web/src/data/sync/cloudTable.ts'
import { createFileSync, type FilesPorts, type FilesRemote, type Transfer } from '../../apps/web/src/data/sync/files.ts'
import { rowKinds } from '../../apps/web/src/data/sync/kinds.ts'
import { createRowSync } from '../../apps/web/src/data/sync/rows.ts'
import { ServerTrouble } from '../../apps/web/src/data/sync/server.ts'
import { createLedger, Usage } from '../../apps/web/src/data/usage/index.ts'
import { reportOf } from '../../apps/web/src/data/usage/report.ts'
import { wordWanted } from '../../apps/web/src/engine/speech/key.ts'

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
    drop: async (epoch, files) => filesDropped.parse(await json('POST', '/api/files/drop', { protocol: 2, epoch, files })),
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
    content,
    app,
    moved,
    remote,
    arrived,
    table,
    rows,
    files,
    explains: createExplainTable(name),
    sounds: createSoundTable(name),
    ledger: createLedger(`${name}-usage`, () => new Date(2026, 11, 24).getTime()),
    offline: (off: boolean) => {
      online = !off
    },
    async meet(pull = true) {
      await files.run(pull)
      const sounds = new Set(await content.sounds.orderBy('file').uniqueKeys())
      if (sounds.size) await files.pushSmall((path) => sounds.has(path))
      await rows.run(pull)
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
  const s = { id: `c001-000${n}`, text: `第${n}句`, tokenHash: more.tokenHash ?? tokenHashOf([]) }
  return { key: explainKey(BOOK, 'zh-Hans', s), bookId: BOOK, native: 'zh-Hans', sentenceId: s.id, text: s.text, tokenHash: s.tokenHash, translation: '译', structure: '', words: [], phrases: [], grammar: [], model: 'm', prompt: 1, flex: false, cost: 0.01, madeAt: 100 + n, ...more }
}
const answer = (key: string, more: Partial<AnswerRow> = {}): AnswerRow => ({ key, result: null, talks: [], model: 'm', cost: 0, madeAt: 1, ...more })
const sound = (n: number, more: Partial<SoundRow> = {}): SoundRow => ({ key: `s/${BOOK}/Kore/c001-000${n}`, lang: 'ja', voice: 'Kore', model: 'm', text: `第${n}句`, file: `books/${BOOK}/speech/Kore/c001-000${n}-1.mp3`, from: 0, to: 1, input: 1, output: 1, cost: 0.1, uses: 1, madeAt: 100, ...more })
const mp3 = (fill: number, seconds = 1) => new Uint8Array(8000 * seconds).fill(fill)
const words = (d: App) => d.explains.under('')

describe('解释、问答、朗读、用量', () => {
  test('同一原文两种分词的解释可分别同步，删除其中一版不动另一版', async () => {
    const [ipad, phone] = await two()
    const a = explain(1)
    const b = explain(1, { tokenHash: tokenHashOf([{ at: [0, 3], lemma: '第1句', pos: 'X' }]), translation: '另一种解释' })
    const undo = await ipad.explains.put([a])
    await phone.explains.put([b])
    for (const d of [ipad, phone]) await d.meet()
    for (const d of [ipad, phone]) {
      await d.rows.watch(BOOK)
      expect(await d.explains.get(a.key)).toEqual(a)
      expect(await d.explains.get(b.key)).toEqual(b)
    }
    await undo()
    await ipad.meet()
    await phone.meet()
    expect(await words(phone)).toEqual([b])
  })
  test('先读齐本书，离线或新增时保留，确认后同步删除，跨月用量仍可查', async () => {
    const [ipad, phone] = await two()
    const cleanup = createCleanup(createDataStore(), () => undefined, phone.app)
    const earlier = createLedger(`${ipad.name}-usage`, () => new Date(2026, 10, 30).getTime())
    const what = { use: 'text', model: 'm', bookId: BOOK } as const
    await earlier.add(what, { requests: 1, cost: 0.5 })
    await phone.ledger.add(what, { requests: 1, cost: 0.25 })
    await ipad.explains.put([explain(1)])
    await ipad.meet()
    await phone.meet()
    expect(await words(phone)).toEqual([])
    connectCloud({
      need: async () => {},
      under: () => [],
      has: () => false,
      freshen: async () => {},
      listen: async () => null,
      async forCleanup(bookId, work) {
        await phone.rows.run()
        if (bookId) await phone.rows.watch(bookId)
        await work()
      },
    })
    try {
      const first = await cleanup.preview(BOOK, 'explain')
      expect(first.count).toBe(1)
      await ipad.explains.put([explain(2)])
      await ipad.meet()
      phone.offline(true)
      await expect(cleanup.clear(BOOK, 'explain', first)).rejects.toThrow()
      expect(await words(phone)).toEqual([explain(1)])
      phone.offline(false)
      const updated = await cleanup.clear(BOOK, 'explain', first)
      expect(updated?.count).toBe(2)
      expect(await words(phone)).toHaveLength(2)
      await cleanup.clear(BOOK, 'explain', updated)
      for (const d of [phone, ipad, phone, ipad]) await d.meet()
      for (const d of [phone, ipad]) {
        await d.rows.watch(BOOK)
        expect(await words(d)).toEqual([])
        expect(reportOf(await d.ledger.since('2026-11-01'), { now: new Date(2026, 11, 24).getTime(), span: 'month', by: 'money', use: null, slot: null }).total.cost).toBe(0.75)
      }
    } finally {
      connectCloud(null)
    }
  })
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
  test('旧缓存里的长文字朗读和词条能同步、能删除，也不会堵住普通行和文件', async () => {
    const [ipad, phone] = await two()
    const text = 'a'.repeat(800)
    const old = sound(1, { key: `w/en/Kore/${text}/`, lang: 'en', text, file: 'words/long.mp3' })
    const next = wordWanted({ text: `${text}b`, lang: 'en' }, 'Kore')
    const card = `c/zh-Hans/en/phrase/${text}///`
    await ipad.sounds.put(old, mp3(1))
    await ipad.sounds.put(sound(2, { key: next.key, text: next.text, file: 'words/second.mp3' }), mp3(2))
    await ipad.explains.putAnswers([answer(card), answer('q/zh-Hans/雨')])
    await ipad.ledger.add({ use: 'text', model: 'm', bookId: BOOK }, { requests: 1, cost: 0.5 })
    await ipad.meet()
    await phone.meet()
    expect(await ipad.waiting()).toEqual([])
    expect(await phone.sounds.get(wordWanted({ text, lang: 'en' }, 'Kore').key)).toEqual(old)
    expect((await phone.sounds.get(next.key))?.text).toBe(next.text)
    expect((await phone.explains.answers('')).map((r) => r.key)).toEqual([card, 'q/zh-Hans/雨'])
    expect(await phone.ledger.since('2026-12-01')).toHaveLength(1)
    expect(phone.files.under('words/')).toHaveLength(2)
    await phone.sounds.remove('w/')
    await phone.explains.removeAnswers()
    await phone.meet()
    const reopened = await open(ipad.who, ipad.name)
    await reopened.meet()
    expect(await reopened.sounds.under('w/')).toEqual([])
    expect(await reopened.explains.answers('')).toEqual([])
  })
  test('同一条长词条在两台同时接着问，按原来的长钥匙合并对话', async () => {
    const [ipad, phone] = await two()
    const card = `c/zh-Hans/en/phrase/${'字'.repeat(900)}///`
    await ipad.meet()
    await phone.meet()
    await ipad.explains.putAnswers([answer(card, { talks: [{ question: '甲', answer: '一' }] })])
    await phone.explains.putAnswers([answer(card, { talks: [{ question: '乙', answer: '二' }] })])
    await ipad.meet(false)
    await phone.meet(false)
    await ipad.meet()
    for (const d of [ipad, phone]) {
      expect((await d.explains.answer(card))?.talks).toHaveLength(2)
      expect(await d.waiting()).toEqual([])
    }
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
  test('超过一段的整章朗读同步后，在另一台能播放、撤销重念、再接上下一句', async () => {
    const [ipad, phone] = await two()
    await ipad.sounds.put(sound(1, { to: 530 }), mp3(1, 530))
    await ipad.meet()
    await phone.meet()
    await phone.rows.watch(BOOK)
    expect(await phone.sounds.under('')).toHaveLength(0)
    await finish(ipad.files.upload(BOOK))
    await ipad.meet()
    await phone.meet()
    await phone.rows.watch(BOOK)
    await finish(phone.files.download(BOOK))
    const first = sound(1)
    const size = 530 * 8000
    const playable = await phone.sounds.sound(first.file)
    expect(playable?.size).toBe(size)
    expect(playable?.type).toBe('audio/mpeg')
    const undo = await phone.sounds.put({ ...first, file: 'new.mp3' }, mp3(9))
    await undo()
    expect((await phone.sounds.sound(first.file))?.size).toBe(size)
    await phone.sounds.put(sound(2), mp3(2))
    await phone.sounds.join([first.key, sound(2).key], 'joined.mp3')
    const joined = await phone.sounds.sound('joined.mp3')
    expect(joined?.size).toBe(size + 8000)
    expect(new Uint8Array((await joined?.slice(size - 1, size + 1).arrayBuffer()) as ArrayBuffer)).toEqual(new Uint8Array([1, 2]))
  })
  test('恢复旧问答后，已确认删除不复活', async () => {
    const [ipad] = await two()
    await ipad.explains.putAnswers([answer('a')])
    await ipad.meet()
    const old = server.db.prepare("SELECT * FROM rows WHERE shelf='answers'").get() as object
    await ipad.explains.removeAnswers()
    await ipad.meet()
    server.db.prepare('INSERT OR REPLACE INTO rows(account,shelf,key,seq,body) VALUES (@account,@shelf,@key,@seq,@body)').run(old)
    server.db.exec("UPDATE facts SET value='again' WHERE name='epoch'")
    await ipad.meet()
    expect(await ipad.explains.answer('a')).toBeFalsy()
    expect(server.db.prepare("SELECT body FROM rows WHERE shelf='answers'").get()).toEqual({ body: null })
  })
  test('超出请求上限的问答保留标记，其他内容可继续上传', async () => {
    const [ipad] = await two()
    await ipad.explains.putAnswers([answer('huge', { model: '文'.repeat(2100000) }), answer('ok')])
    await ipad.meet()
    expect(ipad.rows.held()).toBe(1)
    expect(await ipad.waiting()).toHaveLength(1)
    const again = await open(ipad.who, ipad.name)
    await again.meet()
    expect(again.rows.held()).toBe(1)
    await again.explains.putAnswers([answer('huge', { madeAt: 99 })])
    await again.meet()
    expect(again.rows.held()).toBe(0)
    expect(await ipad.waiting()).toHaveLength(0)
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
  test.each(['预查清单', '提交清单', '确认丢失'])('大文件的%s超时，原任务重试仍须收到服务器确认，不重复上传文件段', async (mode) => {
    const [ipad, phone] = await two()
    const path = at('audio/timeout')
    const blob = new Blob([noise(PART + 17)])
    await ipad.app.files.put({ path, data: blob })
    await ipad.meet()
    const save = ipad.remote.save
    let calls = 0
    ipad.remote.save = async (file) => {
      if (++calls !== (mode === '预查清单' ? 1 : 2)) return save(file)
      if (mode === '确认丢失') await save(file)
      throw new ServerTrouble('timeout')
    }
    const transfer = ipad.files.upload(BOOK)
    if (mode !== '预查清单') await transfer.step()
    await expect(transfer.step()).rejects.toThrow('timeout')
    expect(await ipad.files.waiting()).toBe(1)
    const steps = await finish(transfer)
    expect(await ipad.files.waiting()).toBe(0)
    expect(steps.at(-1)).toEqual({ done: blob.size, total: blob.size })
    expect(ipad.moved.up).toBe(2)
    await phone.meet()
    expect(phone.files.find(path)?.file?.size).toBe(blob.size)
  })
  test('彻底删除时最后两段还在上传，段回来后不能再交清单，让录音复活', async () => {
    let live = true
    const [ipad, phone] = await two({ isLive: () => live })
    const path = at('audio/deleted')
    await ipad.app.files.put({ path, data: new Blob([noise(PART + 17)]) })
    await ipad.meet()
    const transfer = ipad.files.upload(BOOK)
    await transfer.step()
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const put = ipad.remote.putPart
    ipad.remote.putPart = async (...args) => {
      started.resolve()
      await release.promise
      return put(...args)
    }
    const last = transfer.step()
    await started.promise
    live = false
    await ipad.files.forget(BOOK)
    release.resolve()
    await last
    await finish(transfer)
    await phone.meet()
    expect(phone.files.find(path)?.file ?? null).toBeNull()
    expect(await ipad.read(path)).toBeUndefined()
    expect(await ipad.waiting()).toEqual([])
  })
  test('清单已经在路上时先等确认再彻底删除，不留刚交的录音', async () => {
    const [ipad, phone] = await two()
    const path = at('audio/committing')
    await ipad.app.files.put({ path, data: new Blob([noise(PART + 17)]) })
    await ipad.meet()
    const transfer = ipad.files.upload(BOOK)
    await transfer.step()
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const save = ipad.remote.save
    ipad.remote.save = async (file) => {
      started.resolve()
      await release.promise
      return save(file)
    }
    const last = transfer.step()
    await started.promise
    const removed = ipad.files.forget(BOOK)
    release.resolve()
    await Promise.all([last, removed])
    await phone.meet()
    expect(phone.files.find(path)?.file).toBeNull()
    expect(await ipad.read(path)).toBeUndefined()
  })
  test('一边上传一边换成本机新版，只发布新版，不把旧内容算完成', async () => {
    const [ipad, phone] = await two()
    const path = at('audio/replaced')
    await ipad.app.files.put({ path, data: new Blob([noise(PART + 11)]) })
    await ipad.meet()
    const transfer = ipad.files.upload(BOOK)
    await transfer.step()
    await ipad.app.files.put({ path, data: new Blob([noise(PART + 12, 9)]) })
    await finish(transfer)
    await phone.meet()
    expect(phone.files.find(path)?.file?.size).toBe(PART + 12)
    expect(ipad.moved.up).toBe(2)
    expect(await ipad.waiting()).toEqual([])
  })
  test.each(['UnknownError', 'DataCloneError'])('WebKit 无痕窗口拒收 Blob（%s）时可续传并按原格式保存录音', async (error) => {
    const [ipad, phone] = await two()
    const path = at('audio/webkit')
    const bytes = noise(9_000_000)
    await ipad.app.files.put({ path, data: new Blob([bytes], { type: 'audio/mp4' }) })
    await ipad.meet()
    await finish(ipad.files.upload(BOOK))
    await phone.meet()
    const refuseBlob = (_: unknown, row: { data: unknown }) => {
      if (row.data instanceof Blob) throw new DOMException('Error preparing Blob/File data to be stored in object store', error)
    }
    phone.content.files.hook('creating', refuseBlob)
    phone.content.pieces.hook('creating', refuseBlob)
    await finish(phone.files.download(BOOK), 1)
    expect(await phone.app.pieces.count()).toBe(2)
    await finish(phone.files.download(BOOK))
    const saved = await phone.app.files.get(path)
    expect(saved?.type).toBe('audio/mp4')
    expect(Buffer.from(saved?.data as ArrayBuffer).equals(Buffer.from(bytes))).toBe(true)
    expect(phone.files.under('')).toEqual([])
    expect(await phone.app.pieces.count()).toBe(0)
    expect(phone.moved.down).toBe(3)
  })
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
  test('下载到一半云端换了版本，只拼接新清单的所有段', async () => {
    const [ipad, phone] = await two()
    const path = at('audio/replace')
    const send = async (by: number) => {
      const bytes = noise(PART * 2 + 123, by)
      await ipad.app.files.put({ path, data: new Blob([bytes], { type: 'audio/mpeg' }) })
      await ipad.meet()
      await finish(ipad.files.upload(BOOK))
      await phone.meet()
      return bytes
    }
    await send(3)
    const download = phone.files.download(BOOK)
    await download.step()
    const latest = await send(9)
    await finish(download)
    const blob = (await phone.read(path)) as Blob
    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(latest))).toBe(true)
    expect(await phone.app.pieces.count()).toBe(0)
  })
  test('下载中插入另一个文件、已存的段又丢了，也要把两个文件都取全', async () => {
    const [ipad, phone] = await two()
    const send = async (path: string, size: number) => {
      await ipad.app.files.put({ path, data: new Blob([new Uint8Array(size)]) })
      await ipad.meet()
      await finish(ipad.files.upload(BOOK))
      await phone.meet()
    }
    const long = at('audio/long')
    const short = at('audio/short')
    await send(long, PART * 2 + 7)
    const download = phone.files.download(BOOK)
    await download.step()
    await phone.app.pieces.clear()
    await send(short, PART + 12)
    await finish(download)
    expect(((await phone.read(short)) as Blob).size).toBe(PART + 12)
    expect(((await phone.read(long)) as Blob).size).toBe(PART * 2 + 7)
  })
  test('下载和按需读取同时拿同一个文件，只下载一次，不收坏段', async () => {
    const [ipad, phone] = await two()
    const path = at('audio/race')
    await ipad.app.files.put({ path, data: new Blob([noise(PART * 2 + 45)]) })
    await ipad.meet()
    await finish(ipad.files.upload(BOOK))
    await phone.meet()
    const get = phone.remote.getPart
    phone.remote.getPart = async () => new Uint8Array([3])
    await expect(phone.files.need([path])).rejects.toThrow('broken')
    expect(await phone.read(path)).toBeUndefined()
    phone.remote.getPart = get
    await Promise.all([finish(phone.files.download(BOOK)), phone.files.need([path])])
    expect(phone.moved.down).toBe(3)
    expect(phone.arrived.filter((p) => p === path)).toHaveLength(1)
  })
  test('按需下载时清单已更新，旧请求结束也只能拿到新的内容', async () => {
    const [ipad, phone] = await two()
    const path = at('text/chapter.json')
    const send = async (n: number) => {
      await ipad.app.files.put({ path, data: { n } })
      await ipad.meet()
      await phone.meet()
    }
    await send(1)
    const get = phone.remote.getPart
    phone.remote.getPart = async (hash) => {
      const bytes = await get(hash)
      phone.remote.getPart = get
      await send(2)
      return bytes
    }
    await phone.files.need([path])
    expect(await phone.read(path)).toEqual({ n: 2 })
    expect(phone.arrived.filter((p) => p === path)).toHaveLength(1)
  })
  test('待传数包括断网的小文件、排队中的录音和删掉的文件，不算已移除书里保留的本机副本', async () => {
    const [ipad] = await two({ isLive: (id) => id === BOOK })
    await ipad.meet()
    const path = at('text/c001.json')
    await ipad.app.files.bulkPut([
      { path, data: { n: 1 } },
      { path: at('audio/queued'), data: new Blob([new Uint8Array(PART + 1)]) },
      { path: 'books/removed/old', data: { n: 2 } },
    ])
    ipad.offline(true)
    await expect(ipad.files.pushSmall()).rejects.toThrow('offline')
    expect(await ipad.files.waiting()).toBe(2)
    ipad.offline(false)
    await ipad.meet()
    expect(await ipad.files.waiting()).toBe(1)
    await finish(ipad.files.upload(BOOK))
    expect(await ipad.files.waiting()).toBe(0)
    await ipad.app.files.delete(path)
    expect(await ipad.files.waiting()).toBe(1)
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
  test('彻底删除先等云端确认，断网时保留本机副本，重试成功后别的设备马上能看到', async () => {
    const [ipad, phone] = await two()
    const path = at('outline.json')
    await ipad.app.files.put({ path, data: outline() })
    await ipad.meet()
    await phone.meet()
    ipad.offline(true)
    await expect(ipad.files.forget(BOOK)).rejects.toThrow('offline')
    expect(await ipad.read(path)).toEqual(outline())
    ipad.offline(false)
    await ipad.files.forget(BOOK)
    await phone.meet()
    expect(phone.files.under('')).toEqual([])
    expect(await ipad.waiting()).toEqual([])
  })
  test('另一台在删除前换了版本，服务器没确认删除就不能报成功', async () => {
    const [ipad, phone] = await two()
    const path = at('outline.json')
    await ipad.app.files.put({ path, data: outline() })
    await ipad.meet()
    await phone.meet()
    await phone.files.need([path])
    await phone.app.files.put({ path, data: outline({ version: 2 }) })
    await phone.meet()
    await expect(ipad.files.forget(BOOK)).rejects.toThrow('broken')
    expect(await ipad.read(path)).toEqual(outline())
    await ipad.meet()
    expect(await ipad.read(path)).toEqual(outline({ version: 2 }))
  })
  test('离线删除旧文件不能借拉取来的序号删除另一台的新文件', async () => {
    const [a, b] = await two()
    const path = at('timing/x')
    await a.app.files.put({ path, data: { n: 1 } })
    await a.meet()
    await b.meet()
    await b.files.need([path])
    await a.app.files.delete(path)
    await b.app.files.put({ path, data: { n: 2 } })
    await b.meet()
    await a.meet()
    await a.files.need([path])
    expect(await a.read(path)).toEqual({ n: 2 })
    expect(await a.waiting()).toHaveLength(0)
  })
  test('恢复到无法判定的文件时保留两份，重启后还能选择', async () => {
    const [a, b] = await two()
    const path = at('timing/x')
    await a.app.files.put({ path, data: { n: 1 } })
    await a.meet()
    await b.meet()
    await b.files.need([path])
    await b.app.files.put({ path, data: { n: 2 } })
    await b.meet()
    await a.app.files.put({ path, data: { n: 3 } })
    server.db.exec("UPDATE facts SET value='again' WHERE name='epoch'")
    await a.meet()
    const again = await open(a.who, a.name)
    await again.meet()
    const [conflict] = await again.table.conflicts.toArray()
    expect(conflict).toMatchObject({ mine: { data: { n: 3 } }, theirs: { data: { n: 2 } } })
    if (!conflict) throw new Error('缺少待选版本')
    await again.app.files.put({ path, data: { n: 4 } })
    await again.meet()
    await expect(again.files.choose(conflict.id, conflict.seq, false, conflict)).rejects.toThrow()
    expect((await again.table.conflicts.get(conflict.id))?.mine).toMatchObject({ data: { n: 4 } })
    await again.files.choose(conflict.id, conflict.seq, true)
    await again.meet()
    expect(await again.table.conflicts.count()).toBe(0)
    expect(await again.read(path)).toEqual({ n: 4 })
  })
  test('恢复空库时，本机更新的同路径文件不去读取已经消失的旧段', async () => {
    const [a, b] = await two()
    const path = at('timing/changed')
    await a.app.files.put({ path, data: { n: 1 } })
    await a.meet()
    await a.app.files.put({ path, data: { n: 2 } })
    server.db.exec("DELETE FROM file_parts; DELETE FROM parts; DELETE FROM files; UPDATE facts SET value='empty' WHERE name='epoch'")
    await a.meet()
    await b.meet()
    await b.files.need([path])
    expect(await b.read(path)).toEqual({ n: 2 })
    expect(await a.table.conflicts.count()).toBe(0)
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

test('服务端拒绝删除次要出处引用的图片，另一台按需下载，最后一处移除才可释放', async () => {
  const [writer, phone] = await two()
  const path = 'answers/picture'
  const data = 'data:image/png;base64,AAAA'
  await writer.app.files.put({ path, data })
  await writer.meet()
  const files = await writer.remote.pull(null, 0)
  const file = files.files.find((f) => f.path === path)
  if (!file) throw Error('missing')
  const key = { path, seq: file.seq }
  const epoch = files.epoch
  const id = 'same'
  const now = Date.now()
  const record = { id, updatedAt: now, v: 1, kind: 'sentence', lang: 'ja', text: '休業', createdAt: now, source: { from: 'own' }, otherSources: [{ source: { from: 'lookup', image: 'answer:' + path, index: 1 } }] }
  const send = (seq: number, value: object | null) => writer.who.send('POST', '/api/sync/push', { epoch, changes: [{ collection: 'favorites', id, seq, at: now, record: value }] })
  const pushed = await send(0, record)
  expect(pushed.status).toBe(200)
  expect((await writer.remote.drop(epoch, [key])).inUse).toEqual([path])
  await phone.meet()
  await phone.files.need([path])
  expect(await phone.read(path)).toEqual(data)
  const row = (pushed.body as { saved: { seq: number }[] }).saved[0]
  if (!row) throw Error('missing')
  expect((await send(row.seq, null)).status).toBe(200)
  expect((await writer.remote.drop(epoch, [key])).dropped).toHaveLength(1)
})
