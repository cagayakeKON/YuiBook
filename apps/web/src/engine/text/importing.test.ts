import 'fake-indexeddb/auto'
import { readFile } from 'node:fs/promises'
import { PDF_DEFAULTS, type PdfOptions } from '@yuibook/importer'
import { arrange, readPdf } from '@yuibook/importer/pdf'
import { filler, makeEpub } from '@yuibook/importer/testing'
import { makePdf, typeset } from '@yuibook/importer/testing/pdf'
import { testDictionary } from '@yuibook/languages/testing'
import { explainKey, explainVersion, tokenHashOf } from '@yuibook/shared'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { contentStore, dataStore, editSentence, explainTable, finder, getData, loadChapters, removeBook, run, setProgress, showExplains } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { readSample } from '../../testing/shelf.ts'
import { queue } from '../queue/index.ts'
import { createDesk, type Desk } from './desk.ts'
import { guess, likenessOf } from './guess.ts'
import { bookIdOf, freeId, importBook, importJob, nextChapter, pdfIdOf, registerImport, resumeImports } from './importing.ts'

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
  registerImport(() => reopened())
  await queue.start()
})
const jobOf = (id: string) => queue.jobs.getState()[importJob(id)]
/** 接着做的时候，重新打开的那一个 */
let reopened = () => newDesk()
const pdfReader = async () => {
  const part = (name: string) => async () => new Uint8Array(await readFile(new URL(`../../../../../packages/importer/src/pdf/${name}.zip`, import.meta.url)))
  return { arrange, read: (bytes: Uint8Array<ArrayBuffer>, progress?: (now: { done: number; total: number }) => void) => readPdf(bytes, { maps: part('cmaps'), decoders: part('decoders'), progress: (done, total) => progress?.({ done, total }) }) }
}
const newDesk = (): Desk & { close(): void } => ({ ...createDesk(async () => testDictionary(), pdfReader), close: () => undefined })
const epub = (seed = '') =>
  makeEpub({
    title: '雨の本',
    author: '某人',
    nav: [
      ['一', 'p1.xhtml'],
      ['二', 'p2.xhtml'],
      ['三', 'p3.xhtml'],
    ],
    images: { 'a.svg': new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"/>') },
    pages: [`${filler(30)}<p>　${seed}<ruby>雪<rt>ゆき</rt></ruby>が降った。</p>`, `${filler(30)}<div><img src="a.svg"/></div>`, `${filler(30)}<p>　猫が一匹いた。</p>`],
  })
async function start(bytes: Uint8Array<ArrayBuffer>, desk = newDesk(), id?: string, options?: PdfOptions) {
  // 打开以后字节就交出去了，指纹和原文件先留好
  const base = await bookIdOf(bytes)
  const file = new Blob([bytes])
  const preview = await desk.open(bytes, options)
  const bookId = id ?? pdfIdOf(base, preview.pdf?.options)
  const { undo, finished } = await importBook({ id: bookId, file, title: preview.title, author: preview.author, lang: 'ja', cover: { kind: 'title', image: '' }, look: { seed: ['#5a55a8', 36, 73], shape: 'flower' }, ...(preview.pdf && { pdf: preview.pdf.options }) }, desk)
  return { id: bookId, undo, finished, preview }
}
test('引擎异常 预览交接后读取图片列表失败也会释放导入线程', async () => {
  const desk = newDesk()
  desk.close = vi.fn()
  vi.spyOn(desk, 'images').mockRejectedValueOnce(new Error('broken'))
  const { id, finished } = await start(epub('坏图片'), desk)
  await finished
  expect(jobOf(id)?.state).toBe('failed')
  expect(desk.close).toHaveBeenCalledOnce()
})
test('分句时词典失败，不留下原文件、不建书也不排任务', async () => {
  const bytes = epub('词典出错')
  const id = await bookIdOf(bytes)
  const desk = newDesk()
  desk.plan = async () => {
    throw new Error('import.dictionary')
  }
  await expect(start(bytes, desk)).rejects.toThrow('import.dictionary')
  expect(await contentStore.has(`books/${id}/source`)).toBe(false)
  expect(getData().records.books.has(id)).toBe(false)
  expect(jobOf(id)).toBeUndefined()
})
test('交接后线程已退出，任务用保存的原文件重开，不再请求旧线程', async () => {
  const desk = newDesk()
  const images = vi.spyOn(desk, 'images')
  Object.defineProperty(desk, 'closed', { value: true })
  const { id, finished } = await start(epub('重开'), desk)
  await finished
  expect(images).not.toHaveBeenCalled()
  expect(getData().content.get(id)?.outline?.pictures).toBe(true)
  expect(jobOf(id)).toBeUndefined()
})
const book = (id: string) => {
  const b = getData().library.book(id)
  if (!b) throw new Error(`没有这本书：${id}`)
  return b
}

test('选好文件先看到书名、章节和语言', async () => {
  const preview = await newDesk().open(epub())
  expect(preview).toMatchObject({ title: '雨の本', author: '某人', language: 'ja', images: 1, lost: { characters: 0, ruby: 0, images: 0 } })
  expect(preview.chapters.map((c) => c.title)).toEqual(['一', '二', '三'])
  expect(preview.opening[0]).toContain('雨が降っていた')
})
test('看不出语言就不乱猜', () => {
  expect(guess(likenessOf('12345'))).toBeNull()
  expect(guess(likenessOf('他说这件事情很重要，我们应该马上去看一看。'))).toBeNull()
})

describe('导入一本书', () => {
  test('TXT 保留数据重导入，手写译文跟随新读音，主动改过的词只保留改过的字段', async () => {
    const bytes = new TextEncoder().encode('鳥が飛ぶ。\n鳥が飛ぶ。\n鳥が飛ぶ。')
    const { id, finished } = await start(bytes)
    await finished
    const native = book(id).record.explainLang
    const rows = book(id).sentences.map((s) => {
      if (!s) throw Error('没有首章')
      return { key: explainKey(id, native, s), bookId: id, native, sentenceId: s.id, tokenHash: s.tokenHash, text: s.text, translation: '旧译文', structure: '旧结构', words: s.words.map(({ at }) => ({ at, meaning: '旧词义' })), phrases: [], grammar: [], model: 'fake', prompt: 1, flex: false, cost: 0, madeAt: 1 }
    })
    await explainTable.put(rows)
    showExplains()
    for (const i of [0, 2]) {
      const s = book(id).sentences[i]
      if (!s) throw Error('没有这句')
      expect(s.translation).toBe('旧译文')
      const words = i === 0 ? s.words : s.words.map((w, n) => (n ? w : { ...w, reading: 'わたし', meaning: '手写词义', note: '注' }))
      run(editSentence({ bookId: id, sentenceId: s.id, texts: [s.text], translations: ['手写译文'], structure: s.structure, words, from: { native, translation: s.translation, structure: s.structure, words: s.words } }))
    }
    run(removeBook({ bookId: id }))
    const desk = newDesk()
    const chapter = desk.chapter
    desk.chapter = async (index) => {
      const got = await chapter(index)
      for (const s of got.text.sentences) {
        const [first, second] = s.words
        if (!first || !second) throw Error('没有分词')
        first.reading = 'あたらしい'
        first.lemmaReading = 'とり'
        second.reading = 'べつ'
        s.tokenHash = tokenHashOf(s.words)
      }
      return got
    }
    await (await start(bytes, desk)).finished
    const [updated, plain, own] = book(id).sentences
    expect(plain?.words[0]?.reading).toBe('あたらしい')
    expect(updated?.translation).toBe('手写译文')
    expect(updated?.words).toEqual(plain?.words)
    expect(updated).toMatchObject({ tokenHash: plain?.tokenHash, structure: '', explained: 'no' })
    expect(own?.words[0]).toMatchObject({ reading: 'わたし', meaning: '手写词义', note: '注', lemmaReading: 'とり' })
    expect(own?.words[1]?.reading).toBe('べつ')
    expect(own?.tokenHash).toBe(tokenHashOf(own?.words ?? []))
    expect(own?.tokenHash).not.toBe(plain?.tokenHash)
    const record = book(id).record
    dataStore.setContent([[id, await contentStore.load(record)]])
    expect(book(id).chapters[0]?.explainVersions).toEqual([updated, plain, own].map((s) => s && explainVersion(s)))
    await loadChapters(id, ['c001'])
    expect(book(id).sentences[2]?.words).toEqual(own?.words)
  })
  test('原书重新导入，首章直接复用同分词的解释，另一句的旧切法不算完成', async () => {
    const bytes = new TextEncoder().encode('鳥が飛ぶ。\n雨が降った。')
    const { id, finished } = await start(bytes)
    await finished
    const native = book(id).record.explainLang
    const rows = book(id).sentences.map((s, i) => {
      if (!s) throw Error('没有首章')
      const tokenHash = i ? tokenHashOf([]) : s.tokenHash
      return { key: explainKey(id, native, { ...s, tokenHash }), bookId: id, native, sentenceId: s.id, tokenHash, text: s.text, translation: '保存的译文', structure: '', words: s.words.map(({ at }) => ({ at, meaning: '词义' })), phrases: [], grammar: [], model: 'other', prompt: 1, flex: false, cost: 0, madeAt: 1 }
    })
    await explainTable.put(rows)
    showExplains()
    run(removeBook({ bookId: id }))
    await (await start(bytes)).finished
    expect(book(id).sentences.map((s) => [s?.translation, s?.explained])).toEqual([
      ['保存的译文', 'yes'],
      ['', 'no'],
    ])
  })
  test('马上放上书架，句数一开始就知道；做完以后每章都能读，注音、插图都在', async () => {
    const { id, finished } = await start(epub())
    const early = book(id)
    expect(early.chapters.map((c) => c.title)).toEqual(['一', '二', '三'])
    const total = early.sentences.length
    expect(total).toBeGreaterThan(180)
    await finished
    expect(jobOf(id)).toBeUndefined()
    expect(getData().content.get(id)?.outline).toMatchObject({ pictures: true })
    expect(book(id).chapters.every((c) => c.done)).toBe(true)
    const saved = await contentStore.load(book(id).record)
    const packs = await contentStore.loadText(book(id).record, book(id).record.chapters)
    for (const [i, pack] of packs.entries()) {
      expect(saved.outline?.chapters[i]?.explainVersions).toEqual(pack.sentences.map(explainVersion))
      expect(pack.sentences.every((s) => s.tokenHash === tokenHashOf(s.words))).toBe(true)
    }

    await loadChapters(id, ['c001', 'c002'])
    const now = book(id)
    expect(now.sentences).toHaveLength(total)
    const snow = now.sentences.find((s) => s?.text.startsWith('雪'))
    expect(snow?.marks).toEqual([{ at: [0, 1], type: 'ruby', value: 'ゆき' }])
    expect(snow?.words[0]).toMatchObject({ lemma: '雪', reading: 'ゆき' })
    expect(now.chapters[1]?.blocks?.at(-1)).toMatchObject({ type: 'image', size: 'page' })
    const picture = now.chapters[1]?.blocks?.find((b) => b.type === 'image')
    expect(await contentStore.has(`books/${id}/assets/${picture?.file}`)).toBe(true)
    // 第三章还没有读进来，也知道有几句
    expect(now.chapters[2]?.blocks).toBeNull()
    expect(now.sentences.at(-1)).toBeUndefined()
  })
  test('没有读进来的章也找得到：按文字、按词', async () => {
    const { id, finished } = await start(epub('大'))
    await finished
    const b = book(id)
    expect(b.chapters[2]?.blocks).toBeNull()
    const cat = await finder.text(b, '猫が')
    expect(cat).toMatchObject([{ index: b.sentences.length - 1, text: '猫が一匹いた。' }])
    expect((await finder.word(b, '猫')).map((f) => f.id)).toEqual([cat[0]?.id])
    expect(await finder.word(b, 'constructor')).toEqual([])
  })
  test('别的书里解释过的词，意思不带过来：换一句就可能不一样', async () => {
    const { id, finished } = await start(epub('小'))
    await finished
    await loadChapters(id, ['c001'])
    const words = book(id).sentences.flatMap((s) => s?.words ?? [])
    expect(words.some((w) => w.lemma === '私')).toBe(true)
    expect(words.every((w) => w.meaning === '')).toBe(true)
  })
  test('没有正文就报错，不放上空的书', async () => {
    const { size } = getData().records.books
    await expect(start(new TextEncoder().encode('  \n '))).rejects.toThrow()
    expect(getData().records.books.size).toBe(size)
  })
  test('粘贴的文字走同一条路', async () => {
    const { id, finished } = await start(new TextEncoder().encode('女は笑った。\n\n雨が降る。'))
    await finished
    expect(book(id).sentences.map((s) => s?.text)).toEqual(['女は笑った。', '雨が降る。'])
  })
  test('再导入一本时，编号不和已有的重复', async () => {
    const bytes = epub('再')
    const { id, finished } = await start(bytes)
    await finished
    expect(freeId(id)).toBe(`${id}-2`)
  })
})

describe('PDF', () => {
  const paragraphs = Array.from({ length: 30 }, (_, i) => `\u3000${i + 1}番目の駅で、女は静かに雨を見ていた。猫が一匹いて、灯りの消えた町を歩いていた。`)
  const pdf = (seed: string) => makePdf({ title: '雨の本', author: '某人', pages: typeset({ paragraphs: [`\u3000${seed}が降った。`, ...paragraphs], vertical: true, header: '雨の駅', footer: '{n}' }) })
  const sentences = (id: string) => book(id).sentences.map((s) => s?.text)

  test('报进度，和别的格式走同一条路：分句、分词、找得到，每段记着页码', async () => {
    const desk = newDesk()
    const seen: { done: number; total: number }[] = []
    const preview = await desk.open(pdf('雪'), undefined, (now) => void seen.push(now))
    expect(preview).toMatchObject({ title: '雨の本', author: '某人', language: 'ja', images: 0, lost: { characters: 0, ruby: 0 }, pdf: { direction: 'vertical', options: PDF_DEFAULTS } })
    expect(seen.map((s) => s.done)).toEqual(Array.from({ length: (preview.pdf?.pages ?? 0) + 1 }, (_, i) => i))
    const { id, finished } = await start(pdf('雪'))
    await finished
    expect(jobOf(id)).toBeUndefined()
    await loadChapters(id, ['c001'])
    expect(sentences(id).slice(0, 3)).toEqual(['雪が降った。', '1番目の駅で、女は静かに雨を見ていた。', '猫が一匹いて、灯りの消えた町を歩いていた。'])
    expect(book(id).sentences[2]?.words.map((w) => w.lemma)).toContain('猫')
    const [text] = getData().content.get(id)?.text ?? []
    const pages = text?.blocks?.flatMap((b) => (b.type === 'text' ? [b.page] : [])) ?? []
    expect(pages[0]).toBe(1)
    expect(pages.at(-1)).toBe(preview.pdf?.pages)
    expect(getData().content.get(id)?.outline).toMatchObject({ pictures: true, pdf: PDF_DEFAULTS })
  })
  test('换选项不用重读文件；选好以后不再重排', async () => {
    const desk = newDesk()
    const { pdf: before, characters } = await desk.open(pdf('霧'))
    expect(before?.removed).toBeGreaterThan(0)
    const kept = await desk.arrange({ ...PDF_DEFAULTS, margins: false })
    expect(kept.pdf).toMatchObject({ removed: 0, options: { margins: false } })
    expect(kept.characters).toBeGreaterThan(characters)
    expect((await desk.arrange(PDF_DEFAULTS)).characters).toBe(characters)
    await desk.plan('ja')
    await expect(desk.arrange(PDF_DEFAULTS)).rejects.toThrow('import.closed')
    await desk.open(epub('换成 EPUB'))
    await expect(desk.arrange(PDF_DEFAULTS)).rejects.toThrow('import.closed')
  })
  test('做到一半断了，按原来的选项重读原文件，句子编号不变', async () => {
    const options: PdfOptions = { direction: 'vertical', margins: false, reflow: false }
    const desk = newDesk()
    Object.defineProperty(desk, 'closed', { value: true })
    const again = newDesk()
    const open = vi.spyOn(again, 'open')
    reopened = () => again
    try {
      const { id, finished, preview } = await start(pdf('風'), desk, undefined, options)
      expect(id).toMatch(/^b\w+-vml$/)
      await finished
      expect(jobOf(id)).toBeUndefined()
      expect(open).toHaveBeenCalledWith(expect.anything(), options)
      const outline = getData().content.get(id)?.outline
      expect(outline).toMatchObject({ pdf: options, pictures: true })
      expect(outline?.chapters.map((c) => c.title)).toEqual(preview.chapters.map((c) => c.title))
      await loadChapters(id, ['c001'])
      expect(sentences(id).join('')).toContain('雨の駅')
    } finally {
      reopened = () => newDesk()
    }
  })
  /** 两张插图的书。画图的那一步换成替身：这里没有画布，画出来的样子在浏览器里测 */
  const pictured = (seed: string) =>
    makePdf({ title: '雨の本', pages: [...typeset({ paragraphs: [`\u3000${seed}が降った。`, ...paragraphs], vertical: true }), ...[1, 2].map(() => ({ texts: [], pictures: [{ at: [0, 0, 420, 595] as [number, number, number, number] }] })), ...typeset({ paragraphs: ['\u3000猫が一匹いた。'], vertical: true })] })
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
  const drawing = (draw: (file: string) => Promise<Uint8Array<ArrayBuffer> | null>) => {
    const reader = async () => {
      const real = await pdfReader()
      return {
        ...real,
        async read(...args: Parameters<typeof real.read>) {
          const { source } = await real.read(...args)
          return { source: { ...source, draw: ({ file }: { file: string }) => draw(file) }, cover: null }
        },
      }
    }
    return { ...createDesk(async () => testDictionary(), reader), close: vi.fn() }
  }
  const saved = (id: string, file: string) => contentStore.has(`books/${id}/assets/${file}`)

  test('插图和 EPUB 的存在同一个地方，正文里按顺序放着，一张一张画', async () => {
    let busy = 0
    const draw = vi.fn(async () => {
      expect(++busy).toBe(1)
      await Promise.resolve()
      busy--
      return JPEG
    })
    const { id, finished, preview } = await start(pictured('絵'), drawing(draw))
    expect(preview).toMatchObject({ images: 2, lost: { images: 0 } })
    // 预览时不画，用到时才画
    await finished
    expect(jobOf(id)).toBeUndefined()
    const [outline] = [getData().content.get(id)?.outline]
    expect(outline).toMatchObject({ pictures: true })
    const files = draw.mock.calls.map((c) => (c as unknown[])[0] as string)
    expect(files).toHaveLength(2)
    for (const file of files) expect(await saved(id, file)).toBe(true)
    await loadChapters(id, outline?.chapters.map((c) => c.id) ?? [])
    const blocks =
      getData()
        .content.get(id)
        ?.text.flatMap((t) => t.blocks ?? []) ?? []
    expect(blocks.flatMap((b) => (b.type === 'image' ? [`${b.file} ${b.size}`] : []))).toEqual(files.map((f) => `${f} page`))
  })
  test('画到一半断了，重来只画没存好的；拿不到解码器时停下来等，不算书坏了', async () => {
    const first = vi.fn(async (file: string) => {
      if (file.startsWith('p0001')) return JPEG
      if (first.mock.calls.length > 1) throw new Error('worker.failed')
      return JPEG
    })
    const again = vi.fn(async (_: string) => JPEG)
    reopened = () => drawing(again)
    try {
      const { id, finished } = await start(pictured('夜'), drawing(first))
      await finished
      expect(jobOf(id)?.state).toBe('failed')
      const [done, left] = first.mock.calls.map(([file]) => file) as [string, string]
      expect(await saved(id, done)).toBe(true)
      expect(await saved(id, left)).toBe(false)
      queue.resume(importJob(id))
      await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
      expect(again.mock.calls).toEqual([[left]])
      expect(await saved(id, left)).toBe(true)
    } finally {
      reopened = () => newDesk()
    }
  })
  test('有一张画不出来，留一个空位，整本书照样导入', async () => {
    let n = 0
    const { id, finished } = await start(
      pictured('雲'),
      drawing(async () => (n++ ? JPEG : null)),
    )
    await finished
    expect(jobOf(id)).toBeUndefined()
    expect(getData().content.get(id)?.outline).toMatchObject({ pictures: true })
  })
  test('画图的时候取消，后面的不再画，线程关掉', async () => {
    const hold = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const draw = vi.fn(async () => {
      started.resolve()
      await hold.promise
      return JPEG
    })
    const desk = drawing(draw)
    const { id } = await start(pictured('雷'), desk)
    await started.promise
    run(removeBook({ bookId: id }))
    hold.resolve()
    await vi.waitFor(() => expect(desk.close).toHaveBeenCalled())
    expect(draw).toHaveBeenCalledOnce()
  })
  test('选项写进编号：没改过的不写，每一种都不一样', () => {
    const all = (['auto', 'horizontal', 'vertical'] as const).flatMap((direction) => [true, false].flatMap((margins) => [true, false].map((reflow) => pdfIdOf('b1', { direction, margins, reflow }))))
    expect(all[0]).toBe('b1')
    expect(pdfIdOf('b1', undefined)).toBe('b1')
    expect(new Set(all).size).toBe(12)
  })
})

describe('中途断了', () => {
  test('书架记录没有写入时先不做章节，释放线程并保留可继续的任务', async () => {
    const desk = newDesk()
    const closed = vi.spyOn(desk, 'close')
    const chapter = vi.spyOn(desk, 'chapter')
    const check = vi.spyOn(dataStore, 'confirmed').mockRejectedValue(new Error('storage.unsaved'))
    try {
      const { id, finished } = await start(epub('书架写入失败'), desk)
      await finished
      expect(jobOf(id)).toMatchObject({ state: 'failed', done: 0, error: 'storage.unsaved' })
      expect(chapter).not.toHaveBeenCalled()
      expect(closed).toHaveBeenCalledOnce()
      expect(getData().content.get(id)?.outline?.pictures).toBe(false)
      check.mockRestore()
      await dataStore.retrySave()
      queue.resume(importJob(id))
      await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
      expect(getData().content.get(id)?.outline?.pictures).toBe(true)
    } finally {
      check.mockRestore()
    }
  })
  /** 做到第几章时出错 */
  const failing = (at: number, done: number[] = []): Desk & { close(): void } => {
    const desk = newDesk()
    return {
      ...desk,
      chapter: async (n) => {
        if (done.length === at) throw new Error('import.worker')
        done.push(n)
        return desk.chapter(n)
      },
    }
  }
  test('做好的章都在，接着做时只做剩下的', async () => {
    const first: number[] = []
    const { id, finished } = await start(epub('断'), failing(1, first))
    await finished
    expect(first).toEqual([0])
    // 三章，再加上插图
    expect(jobOf(id)).toMatchObject({ state: 'failed', done: 1, total: 4, error: 'import.worker' })
    expect(book(id).chapters.map((c) => c.done)).toEqual([true, false, false])

    // 像重新打开应用那样，只从本机读
    dataStore.setState({ content: new Map([...getData().content].filter(([k]) => k !== id)) })
    await dataStore.loadContent(contentStore)
    const rest: number[] = []
    reopened = () => failing(9, rest)
    queue.drop(importJob(id))
    resumeImports()
    await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
    expect(rest).toEqual([1, 2])
    expect(getData().content.get(id)?.outline?.pictures).toBe(true)

    // 做完的不再做
    resumeImports()
    expect(jobOf(id)).toBeUndefined()
    reopened = newDesk
  })
  test('暂停时做完手上这一章就停，接着做时从下一章开始', async () => {
    const seen: number[] = []
    const desk = failing(9, seen)
    const slow: typeof desk = {
      ...desk,
      chapter: async (n) => {
        const got = await desk.chapter(n)
        queue.pause(importJob(id1))
        return got
      },
    }
    const { id, finished } = await start(epub('停'), slow, id1)
    await finished
    expect(jobOf(id)).toMatchObject({ state: 'paused', done: 1, error: null })
    expect(book(id).chapters.map((c) => c.done)).toEqual([true, false, false])
    queue.resume(importJob(id))
    await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
    expect(book(id).chapters.every((c) => c.done)).toBe(true)
  })
  test('没有网、取不到词典时先停着，有网了自己接着做', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const desk = newDesk()
    const { id, finished } = await start(epub('网'), {
      ...desk,
      chapter: async () => {
        throw new Error('import.dictionary')
      },
    })
    await finished
    expect(jobOf(id)).toMatchObject({ state: 'paused', error: 'offline' })
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    queue.recovered('offline')
    await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
    expect(book(id).chapters.every((c) => c.done)).toBe(true)
  })
  test('取消导入就是不要这本书，撤销以后接着做完', async () => {
    const { id, finished } = await start(epub('消'), failing(1))
    await finished
    const undo = queue.cancel(importJob(id))
    expect(getData().library.book(id)).toBeUndefined()
    expect(jobOf(id)).toBeUndefined()
    undo()
    await vi.waitFor(() => expect(jobOf(id)).toBeUndefined())
    expect(book(id).chapters.every((c) => c.done)).toBe(true)
  })
  test('先做正在读的那一章，再往后，最后补前面的', () => {
    expect(nextChapter([false, false, false, false], 2)).toBe(2)
    expect(nextChapter([false, false, true, false], 2)).toBe(3)
    expect(nextChapter([false, true, true, true], 2)).toBe(0)
    expect(nextChapter([true, true], 0)).toBe(-1)
  })
  test('做到一半移除了，就不再做', async () => {
    const seen: number[] = []
    const desk = failing(9, seen)
    const { id, finished } = await start(
      epub('移'),
      {
        ...desk,
        chapter: async (n) => {
          const got = await desk.chapter(n)
          run(removeBook({ bookId: id0 }))
          return got
        },
      },
      id0,
    )
    await finished
    expect(seen).toEqual([0])
    expect(getData().library.book(id)).toBeUndefined()
  })
  const id0 = 'b-removed'
  const id1 = 'b-paused'
})

test('进度落在没有读进来的章时，位置也知道', async () => {
  const { id, finished } = await start(epub('进'))
  await finished
  const last = book(id).ids.at(-1) ?? ''
  run(setProgress({ bookId: id, sentenceId: last }))
  expect(book(id).indexOf(last)).toBe(book(id).sentences.length - 1)
  // 一记下进度，那一章就会读进来
  await vi.waitFor(() => expect(book(id).sentences.at(-1)?.text).toBe('猫が一匹いた。'))
})
