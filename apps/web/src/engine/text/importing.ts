import { LIMITS, PDF_DEFAULTS, type PdfOptions } from '@yuibook/importer'
import { type BookCover, type BookLook, bookRecord, explainVersion, fingerprint, type Outline } from '@yuibook/shared'
import { addBook, type BookContent, contentStore, dataStore, finder, getData, type Job, nativeLang, refreshEditedTokens, removeBook, run, type Undo } from '../../data/index.ts'
import { fitImage, shortOf } from '../../platform/index.ts'
import { queue, type Runner } from '../queue/index.ts'
import { type Desk, PARSER, type Preview } from './desk.ts'

/** 插图的长边超过这么多像素才缩小。再大也看不出差别，只占空间 */
const PICTURE_MAX = 2400
/** 用完要关掉，把占的内存还回去 */
export type OpenDesk = () => Desk & { readonly closed?: boolean; close(): void }
/** 任务表里的编号 */
export const importJob = (bookId: string): string => `import/${bookId}`
/** 章和插图：每章算一份，插图一起算最后一份 */
export const chaptersOf = ({ done, total }: Pick<Job, 'done' | 'total'>): { done: number; total: number } => ({ done: Math.min(done, total - 1), total: total - 1 })
const progressOf = (outline: Outline) => ({ done: outline.chapters.filter((c) => c.done).length, total: outline.chapters.length + 1 })

/** 同一个文件在两台设备上导入，编号一样 */
export const bookIdOf = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> => `b${await fingerprint(bytes)}`
/**
 * 同一个 PDF 换了选项，分出来的句子就不一样。编号里写上选项，删掉以后换个选项再导入，
 * 原来的收藏和进度不会错接到别的句子上。没有改过选项的，编号和别的格式一样。
 */
export function pdfIdOf(id: string, options: PdfOptions | undefined): string {
  const { direction, margins, reflow } = options ?? PDF_DEFAULTS
  const changed = `${direction === 'auto' ? '' : direction.charAt(0)}${margins ? '' : 'm'}${reflow ? '' : 'l'}`
  return changed ? `${id}-${changed}` : id
}
/** 再导入一本同样的，编号后面加序号 */
export function freeId(id: string): string {
  const { books } = getData().records
  for (let n = 2; ; n++) if (!books.has(`${id}-${n}`)) return `${id}-${n}`
}

/** 正在读的那一章先做，然后往后，最后补前面的 */
export function nextChapter(done: readonly boolean[], near: number): number {
  const after = done.findIndex((d, i) => i >= near && !d)
  return after >= 0 ? after : done.indexOf(false)
}
/** 正在读第几章。还没有读就是正文的第一章 */
export const nearOf = (bookId: string): number => {
  const { library, records } = getData()
  const book = library.book(bookId)
  const at = book?.indexOf(records.progress.get(bookId)?.sentenceId) ?? -1
  const first = book?.chapters.find((c) => c.kind === 'body')?.index ?? 0
  return (at < 0 ? undefined : book?.chapterAt(at)?.index) ?? first
}

const updateContent = (bookId: string, change: (old: BookContent) => BookContent) => {
  const old = getData().content.get(bookId)
  if (old) dataStore.setContent([[bookId, change(old)]])
}
const alive = (bookId: string) => getData().records.books.get(bookId)?.removedAt === null

/** 导入的窗口里已经打开了的书，直接接着用，不用再读一遍 */
const ready = new Map<string, ReturnType<OpenDesk>>()
function forget(bookId: string): void {
  ready.get(bookId)?.close()
  ready.delete(bookId)
}

/** 存着的原文件重新打开，接着上次的目录做 */
async function reopen(bookId: string, lang: string, open: OpenDesk): Promise<ReturnType<OpenDesk> | null> {
  const outline = getData().content.get(bookId)?.outline
  const source = await contentStore.file(`books/${bookId}/source`)
  if (!source || !outline) return null
  const desk = open()
  try {
    const { pdf } = await desk.open(new Uint8Array(await source.arrayBuffer()), outline.pdf)
    const chapters = await desk.plan(lang)
    // 应用更新过、分章的办法变了，做了一半的不能接在一起
    const same = outline.parser === PARSER && chapters.length === outline.chapters.length && chapters.every((c, i) => c.seconds.length === outline.chapters[i]?.seconds.length)
    if (!same) updateContent(bookId, (old) => ({ ...old, outline: { version: 1, parser: PARSER, chapters, pictures: false, ...(pdf && { pdf: pdf.options }) }, text: [], explain: [] }))
    return desk
  } catch (error) {
    desk.close()
    throw error
  }
}

/** 一章一章做，做完一章存一章。什么时候断都行，下次从没做的章接着 */
async function openImport(bookId: string, open: OpenDesk): Promise<Runner | null> {
  let desk = ready.get(bookId)
  ready.delete(bookId)
  try {
    // 确认书架已存好，再看其他标签页有没有先做完。
    await dataStore.confirmed()
    const record = getData().records.books.get(bookId)
    if (!record || !alive(bookId)) return null
    const { outline: saved } = await contentStore.load({ id: bookId, sample: false, explainLang: record.explainLang, chapters: record.chapters, audio: null })
    if (!saved || saved.pictures) return null
    if (getData().content.has(bookId)) updateContent(bookId, (old) => ({ ...old, outline: saved }))
    else dataStore.setContent([[bookId, { outline: saved, text: [], explain: [], timing: {} }]])
    if (!desk || desk.closed) desk = (await reopen(bookId, record.lang, open)) ?? undefined
    if (!desk) return null
    const runner = await importRunner(bookId, desk)
    desk = undefined
    return runner
  } finally {
    // 交给任务以后由任务关闭。提前返回或读图片列表失败时仍归这里关闭。
    desk?.close()
  }
}

async function importRunner(bookId: string, desk: ReturnType<OpenDesk>): Promise<Runner> {
  const now = () => getData().content.get(bookId)?.outline
  const pictures = await desk.images()
  const total = pictures.length
  let first = true
  const chapter = async (list: Outline, index: number) => {
    const { text, find } = await desk.chapter(index)
    if (!alive(bookId)) return null
    const outline: Outline = { ...list, chapters: list.chapters.map((c, i) => (i === index ? { ...c, done: true, explainVersions: text.sentences.map(explainVersion) } : c)) }
    // 正文和“做完了”的标记一起存，不会只存到一半
    await contentStore.putAll({
      [`books/${bookId}/text/${text.chapter}.json`]: text,
      [`books/${bookId}/find/${text.chapter}.json`]: find,
      [`books/${bookId}/outline.json`]: outline,
    })
    // 首章直接使用 Worker 的正文，重新导入或补正文时也要接上已有解释。
    const book = getData().records.books.get(bookId)
    const cached = first && book ? await contentStore.loadExplanations(book, [text.chapter], true) : null
    if (alive(bookId)) refreshEditedTokens(bookId, text)
    updateContent(bookId, (old) => ({
      ...old,
      outline,
      ...(cached && { ...cached, text: [...old.text, text], rows: { ...old.rows, ...cached.rows }, explain: [...old.explain, ...cached.explain] }),
    }))
    first = false
    return progressOf(outline)
  }
  const picture = async (file: string) => {
    const path = `books/${bookId}/assets/${file}`
    const found = (await contentStore.has(path)) ? null : await desk.image(file)
    if (!found) return
    const whole = new Blob([found.bytes], { type: found.type })
    const large = Math.max(found.width, found.height) > PICTURE_MAX && found.type !== 'image/svg+xml'
    await contentStore.putFile(path, large ? await fitImage(whole, PICTURE_MAX) : whole)
  }
  return {
    async step(preview) {
      const list = now()
      if (!list || !alive(bookId)) return null
      const index = nextChapter(
        list.chapters.map((c) => c.done),
        nearOf(bookId),
      )
      if (index >= 0) {
        preview?.({ activity: { stage: 'tokenize', index: index + 1 } })
        return chapter(list, index)
      }
      const file = pictures.shift()
      if (file !== undefined) {
        preview?.({ activity: { stage: 'pictures', units: { done: total - pictures.length - 1, total } } })
        await picture(file)
        preview?.({ activity: { stage: 'pictures', units: { done: total - pictures.length, total } } })
        return progressOf(list)
      }
      preview?.({ activity: { stage: 'save' } })
      const outline = { ...list, pictures: true }
      await contentStore.put(`books/${bookId}/outline.json`, outline)
      updateContent(bookId, (old) => ({ ...old, outline }))
      return null
    },
    close: () => desk.close(),
  }
}
/** 没有网时词典或后台组件取不到，这不是书的毛病，有网了会自己接着做 */
export const orOffline = async <T>(work: Promise<T>): Promise<T> => {
  try {
    return await work
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    throw (code === 'import.dictionary' || code === 'worker.failed' || code === 'worker.closed') && navigator.onLine === false ? new Error('offline') : error
  }
}

/** 还没有做完的书排上去 */
function enqueue(bookId: string): void {
  const outline = getData().content.get(bookId)?.outline
  if (outline && !outline.pictures && alive(bookId)) void queue.add({ id: importJob(bookId), kind: 'import', bookId, ...progressOf(outline) })
}
/** 登记“导入”怎么做。要在 queue.start() 以前 */
export function registerImport(open: OpenDesk): void {
  queue.register('import', {
    lane: 'local',
    async open({ bookId }) {
      const runner = await orOffline(openImport(bookId, open))
      return runner && { step: (preview) => orOffline(runner.step(preview)), close: runner.close }
    },
    // 不要这次导入，就是不要这本书。放回来时接着做
    cancel: ({ bookId }) => run(removeBook({ bookId })),
  })
  dataStore.subscribe(({ records: { books } }, { records: { books: old } }) => {
    if (books === old) return
    for (const [id, was] of old) {
      const gone = books.get(id)?.removedAt !== null
      if (gone && was.removedAt === null) {
        forget(id)
        queue.drop(importJob(id))
      } else if (!gone && was.removedAt !== null) enqueue(id)
    }
  })
}
/** 没有做完又不在任务表里的书也接着做。要在 queue.start() 以后 */
export function resumeImports(): void {
  for (const id of getData().records.books.keys()) if (!queue.jobs.getState()[importJob(id)]) enqueue(id)
}

export interface ImportInput {
  id: string
  file: Blob
  /** 交给后台任务以前，取消或改选文件会中止本次导入。 */
  signal?: AbortSignal
  title: string
  author: string
  lang: string
  explainLang?: string
  cover: BookCover
  look: Pick<BookLook, 'seed' | 'shape'>
  /** 预览 PDF 时用的选项 */
  pdf?: PdfOptions
}
/** 书马上出现在书架上，第一章做好就能读，其余的在后台接着做。desk 里已经打开了这本书，做完由这里关掉 */
export async function importBook(input: ImportInput, desk: ReturnType<OpenDesk>): Promise<{ undo: Undo; finished: Promise<void> }> {
  const { id, lang, signal, explainLang = nativeLang() } = input
  const outline: Outline = { version: 1, parser: PARSER, chapters: await desk.plan(lang), pictures: false, ...(input.pdf && { pdf: input.pdf }) }
  signal?.throwIfAborted()
  if (!outline.chapters.some((c) => c.seconds.length)) throw new Error('empty')
  const book = bookRecord.parse({
    id,
    updatedAt: 0,
    addedAt: 0,
    title: input.title,
    author: input.author,
    lang,
    explainLang,
    chapters: outline.chapters.map((c) => c.id),
    look: input.look,
    cover: input.cover,
  })
  try {
    await contentStore.putImport(id, input.file, outline, signal)
  } catch (cause) {
    signal?.throwIfAborted()
    throw new Error('storage.write', { cause })
  }
  signal?.throwIfAborted()
  finder.forget(id)
  forget(id)
  dataStore.setContent([[id, { outline, text: [], explain: [], timing: {} }]])
  ready.set(id, desk)
  const undo = run(addBook({ book }))
  // 刚选的书马上要读，排在最前面
  return { undo, finished: queue.add({ id: importJob(id), kind: 'import', bookId: id, ...progressOf(outline) }, 'first') }
}

/** 从 PDF 里画出来的一张插图大约多大。原文件里的图压得更紧，不能照文件大小算 */
const DRAWN = 400_000
/** 存得下吗？原文件、图片和正文加起来大约是文件的两倍 */
export const spaceShort = (file: Blob, preview?: Preview): Promise<number> => {
  if (file.size > LIMITS.file) throw new Error('tooBig')
  return shortOf(file.size * 2 + (preview?.characters ?? 0) * 45 + (preview?.pdf ? preview.images * DRAWN : 0))
}
