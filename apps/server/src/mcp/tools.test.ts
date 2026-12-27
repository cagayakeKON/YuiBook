import { bytesOf, type CollectionName, chapterId, editId, favoriteId, partHashOf, pulled, RECORD_MAX, recordSchemas, sentenceId, shapes, tokenHashOf } from '@yuibook/shared'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Device, joined, type Server, startServer } from '../testing/device.ts'
import { CHATGPT, CLAUDE, Outside } from '../testing/outside.ts'
import { postMcp } from '../testing/proxy.ts'

let server: Server
let yui: Device
let claude: Outside
beforeEach(async () => {
  server = await startServer()
  yui = await joined(server, 'yui@example.com')
  claude = new Outside(server, 'Claude', CLAUDE)
  await claude.connect(yui, ['records:read', 'records:add', 'records:edit'])
})
afterEach(() => {
  vi.useRealTimers()
  server.close()
})

const now = Date.now()
const base = { v: 1, updatedAt: now, createdAt: now }
const favorite = (text: string, change: object = {}) => recordSchemas.favorites.parse({ ...base, id: favoriteId('word', 'ja', text, ''), kind: 'word', lang: 'ja', text, meaning: '我写的', source: { from: 'own' }, ...change })
/** 像一台设备那样存进去、拿出来 */
const pull = async (device = yui) => pulled.parse((await device.send('GET', '/api/sync/pull?after=0')).body)
async function put(collection: CollectionName, ...records: { id: string }[]) {
  const { epoch } = await pull()
  const { status } = await yui.send('POST', '/api/sync/push', { epoch, changes: records.map((record) => ({ collection, id: record.id, seq: 0, at: now, record })) })
  if (status !== 200) throw new Error(`没有存进去：${status}`)
}
const kept = async (collection: CollectionName, device = yui) => (await pull(device)).changes.filter((c) => c.collection === collection && c.record).map((c) => recordSchemas[collection].parse(c.record))
const word = (text: string, change: object = {}) => ({ language: 'ja', text, meaning: 'AI 写的', ...change })
const changes = async () => (await yui.send('GET', '/api/apps')).body.changes

test('MCP 工具出错时只对外返回通用提示并记录脱敏类别', async ({ onTestFinished }) => {
  server.db.exec("CREATE TEMP TRIGGER failed BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT, 'private path'); END")
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => log.mockRestore())
  const result = await claude.use('favorites_add', { items: [word('雨')] })
  expect(result.wrong).toBe(true)
  expect(result.said).not.toContain('private path')
  expect(log.mock.calls).toEqual([['mcp.favorites_add', 'SQLITE_CONSTRAINT_TRIGGER']])
  expect(await kept('favorites')).toEqual([])
})

describe('存进收藏', () => {
  test('连接的应用存收藏使用账号母语，不暴露其他设置', async () => {
    await put('settings', recordSchemas.settings.parse({ id: 'all', updatedAt: now, values: { nativeLang: 'ja', voice: 'private-value' } }))
    const result = await claude.use('favorites_add', { items: [word('青空')] })
    expect(JSON.stringify(result)).not.toContain('private-value')
    expect(await kept('favorites')).toMatchObject([{ text: '青空', explainLang: 'ja' }])
  })
  test('设备拉得到，写着是谁存的；读音写成书里的样子，和在书里收藏的是同一条', async () => {
    const { said } = await claude.use('favorites_add', { items: [word('蜻蛉', { reading: 'トンボ', partOfSpeech: 'NOUN', example: { text: '蜻蛉が飛ぶ。', translation: '蜻蜓在飞。' } })], tags: ['昆虫'] })
    const id = favoriteId('word', 'ja', '蜻蛉', 'とんぼ')
    expect(said).toMatchObject({ saved: [{ id, text: '蜻蛉' }], results: [{ index: 0, status: 'saved', id }] })
    const [tag] = await kept('tags')
    expect(tag).toMatchObject({ name: '昆虫' })
    // 刚存的，两个时间一样，应用靠它知道要说一声
    const [saved] = await kept('favorites')
    expect(saved && 'createdAt' in saved && saved.createdAt === saved.updatedAt).toBe(true)
    expect(await kept('favorites')).toMatchObject([{ id, reading: 'とんぼ', by: 'Claude', tags: [tag?.id], sentence: { text: '蜻蛉が飛ぶ。' }, source: { from: 'own' } }])
  })
  test('已经收藏过的一个字都不动，告诉 AI 本来就有；标签也不加上去', async () => {
    const mine = favorite('蜻蛉', { reading: 'とんぼ', id: favoriteId('word', 'ja', '蜻蛉', 'とんぼ') })
    await put('favorites', mine)
    const { said } = await claude.use('favorites_add', { items: [word('蜻蛉'), word('秋')], tags: ['新的'] })
    expect(said).toMatchObject({ saved: [{ text: '秋' }], alreadySaved: ['蜻蛉'] })
    expect((await kept('favorites')).find((f) => f.id === mine.id)).toEqual(mine)
    expect((await claude.use('favorites_add', { items: [word('秋')], tags: ['又一个'] })).said).toMatchObject({ alreadySaved: ['秋'], results: [{ status: 'already_saved', updated: false }] })
    expect((await kept('tags')).map((t) => ('name' in t ? t.name : ''))).toEqual(['新的'])
  })
  test('碰到新版收藏不覆盖，其他单词照常存，只记实际写入的数量', async () => {
    const future = { ...favorite('春'), v: 2, more: '新版的内容' }
    await put('favorites', future)
    const { said } = await claude.use('favorites_add', { items: [word('春'), word('秋')] })
    expect(said).toMatchObject({ saved: [{ text: '秋' }], notSaved: [{ text: '春' }] })
    expect((await pull()).changes.find((r) => r.id === future.id)).toMatchObject({ seq: 1, record: future })
    expect(await changes()).toMatchObject([{ count: 1 }])
    await claude.use('favorites_add', { items: [word('春')], tags: ['不该创建'] })
    expect(await kept('tags')).toEqual([])
    expect(await changes()).toHaveLength(1)
  })
  test('有一个不对，只有那一个没存；格式不对的整个退回去，说哪里不对', async () => {
    expect((await claude.use('favorites_add', { items: [word('秋'), word('冬', { meaning: ' ' })] })).said).toMatchObject({ saved: [{ text: '秋' }], notSaved: [{ text: '冬', reason: 'meaning is empty' }] })
    const wrong = await claude.use('favorites_add', { items: [{ language: 'fr', text: 'a', meaning: 'b' }] })
    expect(wrong.said.results).toMatchObject([{ status: 'invalid', field: 'language' }])
    expect(await kept('favorites')).toHaveLength(1)
  })
  test('句子和语法也能存', async () => {
    await claude.use('favorites_add', { items: [word('蜻蛉が飛ぶ。', { kind: 'sentence' }), word('〜ている', { kind: 'grammar' })] })
    expect((await kept('favorites')).map((f) => f.id).sort()).toEqual([favoriteId('grammar', 'ja', '〜ている'), favoriteId('sentence', 'ja', '蜻蛉が飛ぶ。')].sort())
  })
  test('每批一百条，超过六百条仍能写笔记和标签，空批和超量零写入', async () => {
    const many = (n: number) => Array.from({ length: 100 }, (_, i) => word(`語${n}-${i}`))
    for (const items of [[], [...many(1), word('多')]]) expect((await claude.use('favorites_add', { items })).wrong).toBe(true)
    for (let n = 0; n < 7; n++) expect((await claude.use('favorites_add', { items: many(n) })).said.savedCount).toBe(100)
    const id = favoriteId('word', 'ja', '語0-0')
    expect((await claude.use('note_set', { id, text: 'abc' })).said).toBe('saved')
    expect((await claude.use('favorite_tag', { ids: [id], add: ['词'] })).said.changed).toBe(1)
    expect(server.db.prepare("SELECT count(*) AS n FROM records WHERE collection = 'favorites'").get()).toEqual({ n: 700 })
  })
  test('100 条最长转义文本通过两层请求上限，一批撤销，重试不重复', async () => {
    const items = Array.from({ length: 100 }, (_, i) =>
      word(String(i).padStart(2, '0') + '字'.repeat(998), {
        meaning: '意'.repeat(2000),
        reading: 'あ'.repeat(200),
        detail: '详'.repeat(4000),
        example: { text: '文'.repeat(1000), translation: '译'.repeat(1000) },
      }),
    )
    const body = JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'favorites_add', arguments: { items } } }).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    expect(body.length).toBeGreaterThan(5_500_000)
    const reply = await postMcp(server, { method: 'POST', headers: { authorization: `Bearer ${claude.saved?.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body })
    expect(reply.status).toBe(200)
    expect(await reply.text()).toContain('"savedCount":100')
    expect((await claude.use('favorites_add', { items })).said.savedCount).toBe(0)
    const batches = await changes()
    expect(batches).toHaveLength(1)
    expect((await yui.send('POST', `/api/apps/changes/${batches[0].id}/undo`)).body).toEqual({ kept: 0 })
    expect(await kept('favorites')).toHaveLength(0)
  })
  test('100 条中三项错误，按输入顺序保留 97 条并指出错误字段', async () => {
    const items = Array.from({ length: 100 }, (_, i) => (i === 6 ? { language: 'ja' } : i === 51 ? word(' ', {}) : word('語' + i, i === 99 ? { example: { text: 'x' } } : {})))
    const { said } = await claude.use('favorites_add', { items })
    expect(said.savedCount).toBe(97)
    expect(said.results.filter((r: { status: string }) => r.status === 'invalid')).toMatchObject([
      { index: 6, field: 'text' },
      { index: 51, field: 'text' },
      { index: 99, field: 'example.translation' },
    ])
    expect(await kept('favorites')).toHaveLength(97)
  })
  test('同形异读先分组，示例变个人收藏，逐项校验词性、语言与成对例句', async () => {
    await put('favorites', favorite('雨', { sample: true }))
    const items = [word('明日'), word('明日', { reading: 'あした' }), word('明日', { reading: 'あす' }), word('雨'), word('雨'), word('気が利く', { kind: 'phrase' }), word('春', { partOfSpeech: '名词' }), word('秋', { expectedExplainLang: 'en' }), word('冬', { example: { text: '雪', translation: ' ' } })]
    const { said } = await claude.use('favorites_add', { items })
    expect(said.results.map((r: { status: string }) => r.status)).toEqual(['needs_reading', 'saved', 'saved', 'saved', 'duplicate_in_batch', 'saved', 'invalid', 'invalid', 'invalid'])
    expect((await kept('favorites')).find((f) => f.id === favoriteId('word', 'ja', '雨'))).toMatchObject({ sample: false })
    expect((await kept('favorites')).some((f) => f.type === 'phrase')).toBe(true)
    expect((await claude.use('favorites_add', { items: [...items].reverse() })).said.savedCount).toBe(0)
  })
})

describe('看记录', () => {
  test('收藏：按字、种类、标签找，带着笔记；自己改过的意思算数；示例不给', async () => {
    await put('tags', { ...base, id: 't1', name: '昆虫', order: 1 } as never)
    const a = favorite('蜻蛉', { tags: ['t1'], own: { meaning: '蜻蜓' } })
    await put('favorites', a, favorite('秋', { createdAt: now - 1 }), favorite('例', { sample: true }))
    await put('notes', { id: a.id, v: 1, updatedAt: now, text: '在公园见过' } as never)
    const { said } = await claude.use('favorites_search')
    expect(said).toMatchObject({ total: 2, items: [{ text: '蜻蛉', meaning: '蜻蜓', tags: ['昆虫'], note: '在公园见过' }, { text: '秋' }] })
    const texts = async (ask: object) => (await claude.use('favorites_search', ask as Record<string, unknown>)).said.items.map((i: { text: string }) => i.text)
    expect(await texts({ query: '公园' })).toEqual(['蜻蛉'])
    expect(await texts({ tag: '昆虫' })).toEqual(['蜻蛉'])
    expect(await texts({ kind: 'grammar' })).toEqual([])
    expect(await texts({ limit: 1, offset: 1 })).toEqual(['秋'])
  })
  test('只看得到自己账号的', async () => {
    await put('favorites', favorite('蜻蛉'))
    const other = await joined(server, 'other@example.com')
    const theirs = new Outside(server, 'Claude', CLAUDE)
    await theirs.connect(other)
    expect((await theirs.use('favorites_search')).said).toEqual({ total: 0, items: [] })
    await theirs.use('favorites_add', { items: [word('秋')] })
    expect((await kept('favorites')).map((f) => ('text' in f ? f.text : ''))).toEqual(['蜻蛉'])
  })
  test('书架写着读到哪一章；读的时候点过的词，点得多的在前', async () => {
    const book = (id: string, change: object = {}) => ({ ...base, id, title: id, lang: 'ja', explainLang: 'zh-Hans', chapters: ['一', '二'], look: { seed: ['#445566', null, null], shape: shapes[0] }, cover: { kind: 'art' }, addedAt: now, ...change })
    const books = [book('夢十夜'), book('删掉的', { removedAt: now })].map((b) => b as never)
    await put('books', ...books)
    await put('progress', { ...base, id: '夢十夜', sentenceId: 'c002-0003', openedAt: now } as never)
    await put('words', ...['秋', '冬'].map((lemma, i) => ({ ...base, id: lemma, lang: 'ja', lemma, reading: '', count: i + 1, bookId: '夢十夜', sentenceId: 'c001-0001' })))
    await put('lookups', { ...base, id: 'l1', lang: 'ja', query: '気が利く', meaning: '机灵', ref: { type: 'sentence', bookId: '夢十夜', sentenceId: 'c001-0001' } } as never)
    expect((await claude.use('lookups_list')).said).toMatchObject([{ text: '気が利く', meaning: '机灵' }])
    expect((await claude.use('books_list')).said).toMatchObject([{ title: '夢十夜', chapters: 2, readUpTo: { chapter: 2, title: '二' } }])
    expect((await claude.use('words_list')).said).toMatchObject([
      { text: '冬', times: 2, book: '夢十夜' },
      { text: '秋', times: 1 },
    ])
    expect((await claude.use('words_list', { since: '2999-01-01' })).said).toEqual([])
  })
  test('结构化分页保持文本兼容，数据变化后不继续使用旧位置', async () => {
    await claude.use('favorites_add', { items: [word('一'), word('二'), word('三')] })
    const a = await claude.use('favorites_search', { limit: 1 })
    expect(a.structuredContent).toMatchObject({ total: 3, nextOffset: 1, snapshot: expect.any(String) })
    const query = { limit: 1, offset: 1, snapshot: a.structuredContent?.snapshot }
    const b = await claude.use('favorites_search', query)
    expect(b.said.items[0].id).not.toEqual(a.said.items[0].id)
    await claude.use('favorites_add', { items: [word('四')] })
    expect((await claude.use('favorites_search', query)).wrong).toBe(true)
  })
  test('没有给的权限，工具看不到，硬要用也不行', async () => {
    const reader = new Outside(server, 'ChatGPT', CHATGPT)
    await reader.connect(yui, ['records:read'])
    expect((await reader.tools()).map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual(['books_list', 'favorites_search', 'words_list', 'lookups_list'].map((n) => [n, true]))
    await expect(reader.use('favorites_add', { items: [word('秋')] })).rejects.toThrow()
    expect(await kept('favorites')).toEqual([])
  })
})

describe('改已有的', () => {
  test('能写笔记、改自己写的；用户写的不盖掉', async () => {
    const [a, b] = [favorite('蜻蛉'), favorite('秋')]
    await put('favorites', a, b)
    await put('notes', { id: b.id, v: 1, updatedAt: now, text: '我写的' } as never)
    expect((await claude.use('note_set', { id: a.id, text: '一' })).said).toBe('saved')
    expect((await claude.use('note_set', { id: a.id, text: '二' })).said).toBe('saved')
    expect((await claude.use('note_set', { id: b.id, text: '三' })).said).toContain('left as it is')
    expect((await claude.use('note_set', { id: 'word:ja:没有', text: '三' })).said).toContain('no saved item')
    expect((await kept('notes')).map((n) => ('text' in n ? n.text : '')).sort()).toEqual(['二', '我写的'].sort())
  })
  test('遇到新版笔记不能当成还没写过，收藏本身也不动', async () => {
    const a = favorite('春')
    await put('favorites', a)
    const note = { id: a.id, updatedAt: now, v: 2, text: '我的笔记', more: '新版的内容' }
    await put('notes', note)
    const before = await pull()
    expect(await claude.use('note_set', { id: a.id, text: '覆盖' })).toMatchObject({ wrong: true, said: expect.stringContaining('left unchanged') })
    expect(await pull()).toEqual(before)
    expect(await changes()).toEqual([])
  })
  test('加标签后收藏超过单条上限，不写入，也不留下新标签', async () => {
    const a = favorite('春')
    a.detail = 'x'.repeat(RECORD_MAX - bytesOf(JSON.stringify(a)))
    await put('favorites', a)
    expect(await claude.use('favorite_tag', { ids: [a.id], add: ['季节'] })).toMatchObject({ wrong: true, said: expect.stringContaining('too large') })
    expect((await pull()).seq).toBe(1)
    expect(await changes()).toEqual([])
  })
  test('加标签、去掉标签', async () => {
    const a = favorite('蜻蛉')
    await put('favorites', a)
    expect((await claude.use('favorite_tag', { ids: [a.id, 'word:ja:没有'], add: ['昆虫', '秋天'] })).said).toMatchObject({ changed: 1, unknownIds: ['word:ja:没有'] })
    expect((await claude.use('favorite_tag', { ids: [a.id], add: ['昆虫'], remove: ['秋天'] })).said).toMatchObject({ changed: 1 })
    const [tag] = (await kept('tags')).filter((t) => 'name' in t && t.name === '昆虫')
    expect(await kept('favorites')).toMatchObject([{ tags: [tag?.id] }])
  })
})

describe('撤销', () => {
  const undo = async (id: string) => yui.send('POST', `/api/apps/changes/${id}/undo`)
  test('另一批收藏复用了标签，只撤销这一批收藏和不再使用的标签', async () => {
    await claude.use('favorites_add', { items: [word('風')], tags: ['天气', '风'] })
    const [first] = await changes()
    await claude.use('favorites_add', { items: [word('雨')], tags: ['天气'] })
    expect((await undo(first.id)).body).toEqual({ kept: 0 })
    const tags = await kept('tags')
    expect(tags).toMatchObject([{ name: '天气' }])
    expect(await kept('favorites')).toMatchObject([{ text: '雨', tags: [tags[0]?.id] }])
  })
  test('本批收藏后来改过，要保留它使用的标签', async () => {
    await claude.use('favorites_add', { items: [word('風')], tags: ['天气'] })
    const { epoch, changes: rows } = await pull()
    const f = rows.find((row) => row.collection === 'favorites')
    await yui.send('POST', '/api/sync/push', { epoch, changes: [{ ...f, at: now + 5000, record: { ...f?.record, updatedAt: now + 5000, own: { meaning: '风' } } }] })
    expect((await undo((await changes())[0].id)).body).toEqual({ kept: 1 })
    expect(await kept('tags')).toMatchObject([{ name: '天气' }])
  })
  test('存的一次一起撤销，新建的标签也去掉；设置里写着存了几条', async () => {
    await claude.use('favorites_add', { items: [word('蜻蛉'), word('秋')], tags: ['昆虫'] })
    const [change] = await changes()
    expect(change).toMatchObject({ by: 'Claude', kind: 'words', count: 2, items: ['蜻蛉', '秋'] })
    expect(change).not.toHaveProperty('before')
    expect((await yui.send('GET', '/api/apps')).body.apps).toMatchObject([{ name: 'Claude', saved: 2, onlyWords: true }])
    expect((await undo(change.id)).body).toEqual({ kept: 0 })
    expect([await kept('favorites'), await kept('tags'), await changes()]).toEqual([[], [], []])
    expect((await undo(change.id)).status).toBe(404)
  })
  test('一百条中人工改两条，另一应用改一条，撤销只处理其余九十七条', async () => {
    await claude.use('favorites_add', { items: Array.from({ length: 100 }, (_, i) => word('語' + i)) })
    const [batch] = await changes()
    const page = await pull()
    const list = page.changes.filter((c) => c.collection === 'favorites')
    const at = now + 5000
    expect((await yui.send('POST', '/api/sync/push', { epoch: page.epoch, changes: list.slice(0, 2).map((c) => ({ ...c, at, record: { ...c.record, updatedAt: at, own: { meaning: '人工修改' } } })) })).status).toBe(200)
    const other = new Outside(server, 'other', CHATGPT)
    await other.connect(yui, ['records:edit'])
    await other.use('note_set', { id: list[2]?.id, text: '另一份' })
    expect((await undo(batch.id)).body).toEqual({ kept: 3 })
    expect((await undo(batch.id)).status).toBe(404)
    expect(await kept('favorites')).toHaveLength(3)
    expect(await kept('notes')).toMatchObject([{ text: '另一份', by: 'other' }])
  })
  test('用户后来改过的那一条不动，告诉用户有几条', async () => {
    await claude.use('favorites_add', { items: [word('蜻蛉'), word('秋')] })
    const [f] = (await pull()).changes.filter((c) => c.id === favoriteId('word', 'ja', '秋', ''))
    const { epoch } = await pull()
    await yui.send('POST', '/api/sync/push', { epoch, changes: [{ ...f, at: now + 5000, record: { ...f?.record, updatedAt: now + 5000, own: { meaning: '秋天' } } }] })
    const [changed] = await changes()
    expect(changed.items).toEqual(['蜻蛉', null])
    expect(JSON.stringify(changed)).not.toContain('秋天')
    expect((await undo(changed.id)).body).toEqual({ kept: 1 })
    expect(await kept('favorites')).toMatchObject([{ text: '秋', own: { meaning: '秋天' } }])
  })
  test('笔记撤销以后是原来的那一份；别的账号撤销不了', async () => {
    const a = favorite('蜻蛉')
    await put('favorites', a)
    await claude.use('note_set', { id: a.id, text: '一' })
    await claude.use('note_set', { id: a.id, text: '二' })
    const [last] = await changes()
    const other = await joined(server, 'other@example.com')
    expect((await other.send('POST', `/api/apps/changes/${last.id}/undo`)).status).toBe(404)
    await undo(last.id)
    expect(await kept('notes')).toMatchObject([{ text: '一', by: 'Claude' }])
  })
  test('跨应用笔记连续倒序撤销恢复作者，标签重叠不写入', async () => {
    const other = new Outside(server, 'Claude', CHATGPT)
    await other.connect(yui, ['records:edit'])
    const a = favorite('雨')
    await put('favorites', a)
    const id = a.id
    await claude.use('note_set', { id, text: 'first' })
    await other.use('note_set', { id, text: 'second' })
    expect((await other.use('favorite_tag', { ids: [id], add: ['ABC'], remove: ['abc'] })).wrong).toBe(true)
    const [second, first] = await changes()
    expect(second.app).not.toBe(first.app)
    expect((await undo(second.id)).body.kept).toBe(0)
    expect(await kept('notes')).toMatchObject([{ text: 'first', appId: first.app }])
    expect((await undo(first.id)).body.kept).toBe(0)
    expect(await kept('notes')).toEqual([])
  })
  test('跨过 20 批继续查看，最后一页和指定批次均可用', async () => {
    for (let i = 0; i < 21; i++) await claude.use('favorites_add', { items: [word('词' + i)] })
    const page = (await yui.send('GET', '/api/apps')).body
    expect(page.changes).toHaveLength(20)
    expect(page.hasOlder).toBe(true)
    const rest = (await yui.send('GET', '/api/apps?before=' + page.changes[19].id)).body
    expect(rest.changes).toHaveLength(1)
    expect(rest.hasOlder).toBe(false)
    expect((await yui.send('GET', '/api/apps?only=' + rest.changes[0].id)).body.changes).toEqual(rest.changes)
  })
  test('九十天以前的不再列出来', async () => {
    await claude.use('favorites_add', { items: [word('秋')] })
    vi.useFakeTimers({ toFake: ['Date'], now: now + 91 * 24 * 3600_000 })
    await yui.signIn('yui@example.com')
    expect(await changes()).toEqual([])
  })
})

describe('看正文', () => {
  const book = (id: string, change: object = {}) => recordSchemas.books.parse({ ...base, addedAt: now, id, title: '雨の本', lang: 'ja', explainLang: 'zh-Hans', chapters: ['一', '二', '三'], look: { seed: ['#445566', null, null], shape: shapes[0] }, cover: { kind: 'art' }, ...change })
  const progress = (id: string, sentence: string | null, openedAt = now) => ({ id, v: 1, updatedAt: now, openedAt, sentenceId: sentence })
  /** 一章五句，前两句是一段，写着是第几章第几句 */
  async function chapter(bookId: string, n: number, texts = [1, 2, 3, 4, 5].map((i) => `${n}章${i}句。`)) {
    const id = chapterId(n)
    const sentences = texts.map((text, i) => ({ id: sentenceId(id, i + 1), paragraph: Math.max(0, i - 1), text, words: [], tokenHash: tokenHashOf([]) }))
    const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, chapter: id, title: `第${n}章`, sentences }))
    const parts = [await partHashOf(bytes)]
    const account = (server.db.prepare('SELECT id FROM user').get() as { id: string }).id
    await server.files.putPart(account, parts[0] as string, bytes, false)
    expect(server.files.save(account, { epoch: (await pull()).epoch, path: `books/${bookId}/text/${id}.json`, seq: 0, size: bytes.byteLength, type: 'application/json', parts }).state).toBe('saved')
  }
  let reader: Outside
  beforeEach(async () => {
    reader = new Outside(server, 'ChatGPT', CHATGPT)
    await reader.connect(yui, ['text:read'])
    await put('books', book('rain'), book('old', { title: '古い本' }))
    await put('progress', progress('rain', 'c002-0003'), progress('old', null, now - 1000))
    for (const n of [1, 2, 3]) await chapter('rain', n)
  })

  test('没有勾“看正文”的，这两个工具看不到；只勾了它的，看不到记录', async () => {
    expect((await claude.tools()).map((t) => t.name)).not.toContain('book_read')
    expect((await reader.tools()).map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
      ['book_read', true],
      ['book_search', true],
    ])
    await expect(claude.use('book_read')).rejects.toThrow()
  })
  test('什么都不写，就是最近打开的那本、刚读过的几句；一段一行', async () => {
    expect((await reader.use('book_read')).said).toMatchObject({ bookId: 'rain', book: '雨の本', language: 'ja', chapter: { number: 2, title: '第2章' }, sentences: { from: 1, to: 3, readSoFar: 3 }, text: '2章1句。2章2句。\n2章3句。' })
    expect((await reader.use('book_read', { limit: 1 })).said).toMatchObject({ sentences: { from: 3, to: 3 }, text: '2章3句。' })
  })
  test('只到读过的地方：后面的句子、后面的章节都不给，搜也搜不到', async () => {
    const all = JSON.stringify([(await reader.use('book_read', { chapter: 2, start: 1, limit: 40 })).said, (await reader.use('book_search', { query: '章' })).said])
    expect(all).toContain('2章3句')
    expect(all).not.toMatch(/2章[45]句|3章/)
    const later = await reader.use('book_read', { chapter: 3 })
    expect([later.wrong, later.said]).toEqual([true, expect.stringContaining('only read up to chapter 2')])
    expect((await reader.use('book_search', { query: '3章' })).said).toMatchObject({ total: 0, items: [] })
  })
  test('接着往下读：next 指着的地方，一直到读到的那一句为止', async () => {
    const texts: string[] = []
    let ask: { chapter: number; start?: number } | undefined = { chapter: 1 }
    for (let turn = 0; ask && turn < 9; turn++) {
      const { said } = await reader.use('book_read', { ...ask, limit: 2 })
      texts.push(said.text.replaceAll('\n', ''))
      ask = said.next
    }
    expect(texts.join('')).toBe('1章1句。1章2句。1章3句。1章4句。1章5句。2章1句。2章2句。2章3句。')
  })
  test('用户改过的按改过的：合并、拆开、删掉；拆开的只给读到的那一段', async () => {
    const piece = (id: string, text: string) => ({ id, text, tokenHash: tokenHashOf([]), translation: '', structure: '', words: [], grammar: [] })
    const edit = (sentence: string, covers: string[], pieces: object[]) => recordSchemas.edits.parse({ ...base, id: editId('rain', sentence), bookId: 'rain', sentenceId: sentence, covers, pieces })
    await put('edits', edit('c001-0001', ['c001-0001', 'c001-0002'], [piece('c001-0001', '合起来。')]), edit('c001-0004', ['c001-0004'], []), edit('c002-0003', ['c002-0003'], [piece('c002-0003', '前半、'), piece('c002-0003.2', '後半。')]))
    expect((await reader.use('book_read', { chapter: 1 })).said).toMatchObject({ sentences: { from: 1, to: 3, readSoFar: 3 }, text: '合起来。\n1章3句。\n1章5句。' })
    expect((await reader.use('book_read')).said.text).toBe('2章1句。2章2句。\n前半、')
    expect((await reader.use('book_search', { query: '合起来' })).said).toMatchObject({ total: 1, items: [{ chapter: 1, start: 1, text: '合起来。' }] })
  })
  test('还看不了的，告诉 AI 是为什么：没有开始读、示例书、正文还没有传上来、没有这本书', async () => {
    await put('books', book('oz', { sample: true }), book('new'))
    await put('progress', progress('oz', 'c001-0001'), progress('new', 'c001-0001'))
    for (const [id, why] of [
      ['old', 'not started'],
      ['oz', 'sample book'],
      ['new', 'not on the server yet'],
      ['nope', 'no such book'],
    ]) {
      const { said, wrong } = await reader.use('book_read', { book: id })
      expect([id, wrong, said]).toEqual([id, true, expect.stringContaining(why as string)])
    }
  })
  test('同号合并句未经新进度确认，搜索和读取都不会越过旧边界', async () => {
    const id = 'c002-0003'
    await put('edits', recordSchemas.edits.parse({ ...base, id: editId('rain', id), bookId: 'rain', sentenceId: id, covers: [id, 'c002-0004'], pieces: [{ id, text: '后文秘密', tokenHash: tokenHashOf([]), translation: '', structure: '', words: [], grammar: [] }] }))
    expect((await reader.use('book_read')).said.sentences.to).toBe(2)
    expect((await reader.use('book_search', { query: '秘密' })).said.total).toBe(0)
  })
  test('按位置续搜并核对引文；回退进度后旧位置与出处均失效', async () => {
    const editor = new Outside(server, 'Claude', CLAUDE)
    await editor.connect(yui, ['text:read', 'records:add'])
    const first = (await editor.use('book_search', { book: 'rain', query: '章', limit: 5 })).said
    expect(first.next).toEqual({ book: 'rain', chapter: 2, start: 1 })
    expect((await editor.use('book_search', { ...first.next, query: '章' })).said.items).toHaveLength(3)
    const quote = word('章', { source: { book: 'rain', sentenceId: 'c002-0001' }, example: { text: '2章1句。', translation: '第2章第1句' } })
    expect((await editor.use('favorites_add', { items: [quote] })).said.savedCount).toBe(1)
    expect(await kept('favorites')).toMatchObject([{ source: { from: 'book', bookId: 'rain', sentenceId: 'c002-0001' } }])
    const page = await pull()
    const current = page.changes.find((c) => c.collection === 'progress' && c.id === 'rain')
    await yui.send('POST', '/api/sync/push', { epoch: page.epoch, changes: [{ ...current, at: now + 1, record: progress('rain', 'c001-0003') }] })
    expect((await editor.use('book_read', first.next)).wrong).toBe(true)
    expect((await editor.use('book_search', { ...first.next, query: '章' })).said.items).toEqual([])
    expect((await editor.use('favorites_add', { items: [quote] })).said.results[0].field).toBe('source')
  })
  test('搜索到一半撤销授权，不向应用交出已读结果', async () => {
    const whole = server.files.whole
    const spy = vi.spyOn(server.files, 'whole').mockImplementationOnce(async (...args) => {
      const value = await whole(...args)
      await yui.send('POST', '/api/apps/open', { open: false })
      return value
    })
    try {
      const result = await reader.use('book_search', { book: 'rain', query: '章' })
      expect(result.wrong).toBe(true)
      expect(JSON.stringify(result)).not.toContain('1章1句')
    } finally {
      spy.mockRestore()
    }
  })
  test('一次最多 40 句', async () => {
    expect((await reader.use('book_read', { limit: 41 })).wrong).toBe(true)
  })
})
