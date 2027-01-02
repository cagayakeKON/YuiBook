import 'fake-indexeddb/auto'
import { nativeLanguages } from '@yuibook/languages'
import { explainVersion, lookupResult, tokenHashOf } from '@yuibook/shared'
import { afterEach, expect, test, vi } from 'vitest'
import { readSample } from '../../testing/shelf.ts'
import { createContentStore, sampleCover } from './index.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('导入目录写入时配额不足，原文件和目录一起回滚，重试可以正常保存', async () => {
  const files = createContentStore(crypto.randomUUID())
  const book = new Blob(['book'])
  const outline = { version: 1 as const, parser: 2, chapters: [], pictures: false }
  const put = IDBObjectStore.prototype.put
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (value.path === 'books/test/outline.json') throw new DOMException('private', 'QuotaExceededError')
    return put.call(this, value, key)
  })
  await expect(files.putImport('test', book, outline)).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(await files.list('books/test/')).toEqual([])
  spy.mockRestore()
  await files.putImport('test', book, outline)
  expect(await (await files.file('books/test/source'))?.text()).toBe('book')
  expect(await files.read('books/test/outline.json')).toEqual(outline)
})

test('导入中途取消不覆盖之前的原文件和目录，WebKit 拒绝 Blob 时仍可重试', async () => {
  const files = createContentStore(crypto.randomUUID())
  const outline = { version: 1 as const, parser: 2, chapters: [], pictures: false }
  await files.putImport('test', new Blob(['old']), outline)
  const controller = new AbortController()
  const put = IDBObjectStore.prototype.put
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, value, key) {
    controller.abort()
    return put.call(this, value, key)
  })
  const next = { ...outline, parser: 3 }
  await expect(files.putImport('test', new Blob(['new']), next, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await (await files.file('books/test/source'))?.text()).toBe('old')
  expect(await files.read('books/test/outline.json')).toEqual(outline)
  spy.mockImplementationOnce(() => {
    throw new DOMException('blob', 'DataCloneError')
  })
  await files.putImport('test', new Blob(['new']), next)
  expect(await (await files.file('books/test/source'))?.text()).toBe('new')
  expect(await files.read('books/test/outline.json')).toEqual(next)
})

test('离线能打开所有示例书，切换解释保留每一句、词的位置和语法编号', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  const files = createContentStore(crypto.randomUUID())
  const { books } = await files.samples()
  expect(books).toHaveLength(6)
  for (const { id, chapters } of books) {
    expect(sampleCover(id)).toMatch(/^data:image\/webp;base64,/)
    const book = { id, sample: true, explainLang: 'zh-Hans' }
    const base = await files.loadChapters(book, chapters)
    expect(base.explanationState).toBeUndefined()
    const original = base.text.flatMap((pack) => pack.sentences)
    for (const s of original) expect(s.tokenHash).toBe(tokenHashOf(s.words))
    const zh = base.explain.flatMap((pack) => pack.sentences)
    expect(zh.map((s) => s.id)).toEqual(original.map((s) => s.id))
    for (const { code } of nativeLanguages) {
      const content = await files.loadExplanations({ ...book, explainLang: code }, chapters)
      expect(content.explainLang).toBe(code)
      const translated = content.explain.flatMap((pack) => pack.sentences)
      expect(translated).toHaveLength(zh.length)
      translated.forEach((s, i) => {
        const reference = zh[i]
        const source = original[i]
        if (!source) throw Error('缺少对应的示例原文')
        expect(s.sourceVersion).toBe(explainVersion(source))
        expect(s).toMatchObject({ id: reference?.id, textVersion: reference?.textVersion, state: 'done' })
        expect(s.translation).toBeTruthy()
        expect(s.words.map((w) => [w.at, !!w.note])).toEqual(reference?.words.map((w) => [w.at, !!w.note]))
        expect(s.words.every((w) => w.meaning)).toBe(true)
        expect(s.grammar.map((p) => p.id)).toEqual(reference?.grammar.map((p) => p.id))
        expect(s.grammar.every((p) => p.meaning && p.detail && p.example)).toBe(true)
        if (code !== 'zh-Hans') {
          expect(s.translation).not.toBe(original[i]?.text)
          expect(s.translation).not.toBe(reference?.translation)
          expect(s.structure).toBeTruthy()
          expect(s.structure).not.toBe(reference?.structure)
        }
      })
    }
  }
  expect(fetch).not.toHaveBeenCalled()
})

test('四类查询和八组预置追问都按语言内置，查询原文和图片原句保持一致', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  const files = createContentStore(crypto.randomUUID())
  const read = async (lang: string) => lookupResult.array().parse(await files.examples(lang))
  const zh = await read('zh-Hans')
  for (const { code } of nativeLanguages) {
    const results = await read(code)
    expect(results.map((r) => r.kind)).toEqual(['word', 'phrase', 'sentence', 'image'])
    results.forEach((r, i) => {
      const source = zh[i]
      expect(r.query).toBe(source?.query)
      expect(r.lines.map((l) => l.text)).toEqual(source?.lines.map((l) => l.text))
      expect(r.lines.every((l) => !('box' in l))).toBe(true)
      expect(r.followUps).toHaveLength(2)
      expect(r.followUps.every((f) => f.question && f.answer)).toBe(true)
      if (code !== 'zh-Hans') {
        expect(r.meaning).not.toBe(source?.meaning)
        expect(r.note).not.toBe(source?.note)
        r.followUps.forEach((f, n) => {
          expect(f.question).not.toBe(source?.followUps[n]?.question)
          expect(f.answer).not.toBe(source?.followUps[n]?.answer)
        })
      }
    })
  }
  expect(fetch).not.toHaveBeenCalled()
})

test('示例包缺失时能读正文并标记解释失败，单独换语言会报错。用户导入的书可以没有预制解释', async () => {
  const files = createContentStore(crypto.randomUUID(), async (path) => (path.includes('/explain/') ? null : readSample(path)))
  const book = { id: 'neko', explainLang: 'en', sample: true }
  const content = await files.loadChapters(book, ['c001'])
  expect(content.text).toHaveLength(1)
  expect(content).toMatchObject({ explainLang: 'en', explanationState: 'failed', explain: [] })
  await expect(files.loadExplanations(book, ['c001'])).rejects.toThrow('content.missing')
  await expect(files.loadExplanations({ ...book, sample: false }, ['c001'])).resolves.toEqual({ explainLang: 'en', explain: [], rows: { c001: [] } })
  await expect(createContentStore(crypto.randomUUID()).examples('missing')).rejects.toThrow('content.missing')
})

test.each([
  ['没有写格式', '', 'ftypM4B ', 'audio/mp4'],
  ['写的是通用格式', 'application/octet-stream', 'ftypM4B ', 'audio/mp4'],
  ['写的是别名', 'audio/x-m4b', 'ftypM4A ', 'audio/mp4'],
  ['开头认不出来，留着原来写的', 'audio/aac', 'unknown!', 'audio/aac'],
  ['开头认不出来，也没有写', '', 'unknown!', 'audio/mpeg'],
])('早先存下的录音%s，播放前按内容补上，内容不变', async (_, type, mark, want) => {
  const files = createContentStore(crypto.randomUUID())
  const sound = new Blob([new Uint8Array([0, 0, 0, 28]), mark, 'sound'], { type })
  await files.putFile('books/a/audio/user-1', sound)
  const given = vi.fn((_data: Blob) => 'blob:a')
  expect(await files.audioUrl({ id: 'a', sample: false }, 'audio/user-1', given)).toBe('blob:a')
  const data = given.mock.calls[0]?.[0] as Blob
  expect(data.type).toBe(want)
  expect(new Uint8Array(await data.arrayBuffer())).toEqual(new Uint8Array(await sound.arrayBuffer()))
})
