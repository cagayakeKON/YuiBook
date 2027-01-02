import type { BookLook, ExplainPack, FindPack, Outline, TextPack, TimingPack } from '@yuibook/shared'
import { bookOf, explainPack, findPack, parseOutlineFast, parseTextPackFast, timingPack } from '@yuibook/shared'
import { attempt, fallback } from '../../errors.ts'
import { type ExplainRow, explainPrefix } from '../explains/row.ts'
import { readLater } from '../notices.ts'
import { cloud } from './cloud.ts'
import { asBlob, Files, saveBlob, soundTypeIn } from './files.ts'

export { CONTENT_DB } from './files.ts'
export { sampleCover } from './sampleCovers.ts'

/** 处理好的内容，按章存成文件。自带的示例书从应用里读，自己导入的存在本机 */
export interface BookContent {
  /** 示例书没有，一次全部读进来 */
  outline: Outline | null
  /** 已经读进来的章 */
  text: TextPack[]
  explain: ExplainPack[]
  /** 这份解释实际使用的语言。换语言期间只保留正文，不能用旧解释或把读取失败当成还没做。 */
  explainLang?: string
  explanationState?: 'loading' | 'failed'
  /** AI 做好、存在本机的解释，按章放 */
  rows?: Record<string, ExplainRow[]>
  /** 每份录音一组，编号是录音的编号 */
  timing: Record<string, TimingPack[]>
}
export interface SampleBook {
  id: string
  title: string
  section?: string
  author: string
  lang: string
  chapters: string[]
  look: BookLook
  audio?: { id: string; name: string; file: string; duration: number }
}
export interface SampleIndex {
  books: SampleBook[]
  tags: string[]
  favorites: { kind: 'word' | 'sentence' | 'grammar'; book: string; sentence: string; lemma?: string; grammar?: string; tags: string[]; note?: string }[]
}

interface StoredBook {
  id: string
  sample: boolean
  explainLang: string
}
type Explanations = Pick<BookContent, 'explain' | 'explanationState'> & { explainLang: string; rows: Record<string, ExplainRow[]> }
export interface ContentStore {
  samples(): Promise<SampleIndex>
  /** 查询的例子，按母语分 */
  examples(lang: string): Promise<unknown>
  /** 打开应用时读，只看本机有的：有目录的只读目录，正文以后用 loadChapters 取。下面别的几个，本机没有的会去云端拿 */
  load(book: StoredBook & { chapters: string[]; audio: { id: string } | null }): Promise<BookContent>
  loadChapters(book: StoredBook, chapters: string[]): Promise<Pick<BookContent, 'text'> & Explanations>
  /** 不重读正文。切换语言时读取失败就抛出，首次载入时保留正文并标记解释读取失败。 */
  loadExplanations(book: StoredBook, chapters: string[], keepText?: boolean): Promise<Explanations>
  /** 只要正文，不放进内存里的书架 */
  loadText(book: { id: string; sample: boolean }, chapters: readonly string[]): Promise<TextPack[]>
  /** 找东西用的那一份，比正文小得多 */
  loadFind(book: { id: string }, chapter: string): Promise<FindPack | null>
  loadTiming(book: { id: string; sample: boolean; chapters: string[] }, audioId: string): Promise<TimingPack[]>
  put(path: string, data: unknown): Promise<void>
  /** 一起存：要么都在，要么都不在 */
  putAll(files: Record<string, unknown>): Promise<void>
  /** 存过的一份数据。没有就是 null */
  read(path: string): Promise<unknown>
  /** 存在本机的文件，例如原来的 EPUB、整个录音。很大，所以不自动去云端拿 */
  file(path: string): Promise<Blob | null>
  has(path: string): Promise<boolean>
  /** 以这几个字开头的文件有哪些 */
  list(prefix: string): Promise<string[]>
  /** 以这几个字开头的，云端有、本机没有的都拿来。后台线程里拿不到，所以先由页面拿好 */
  bring(prefix: string): Promise<void>
  /** 下载到一半的段，只留这几本书的 */
  clearPieces(keep: (bookId: string) => boolean): Promise<void>
  remove(paths: string[]): Promise<void>
  /** 书里的图片，可以直接放进 img */
  imageUrl(bookId: string, file: string): Promise<string | null>
  /** 录音 */
  putFile(path: string, file: Blob): Promise<void>
  /** 同一次导入的原文件和目录一起提交，失败时旧版本仍可用。 */
  putImport(id: string, file: Blob, outline: Outline, signal?: AbortSignal): Promise<void>
  /** 录音的地址，可以直接交给播放器 */
  audioUrl(book: { id: string; sample: boolean }, file: string, localUrl?: (data: Blob, online: () => Promise<string | null>) => string): Promise<string | null>
}

const SAMPLES = `${import.meta.env?.BASE_URL ?? '/'}samples`

export function createContentStore(name: string, readSample: (path: string) => Promise<unknown> = bundledSample): ContentStore {
  const db = new Files(name)
  const blob = async (path: string): Promise<Blob | null> => asBlob(await db.files.get(path))
  /** 本机没有的，去云端拿来再看 */
  const wanted = async (path: string) => {
    const here = await db.files.get(path)
    if (here || !cloud.under(path).length) return here
    await cloud.need([path])
    return db.files.get(path)
  }
  const read = async (book: { id: string; sample: boolean }, path: string, onlyHere = false) => {
    if (book.sample && !path.startsWith('timing/user')) return readSample(`${book.id}/${path}`)
    const full = `books/${book.id}/${path}`
    return (await (onlyHere ? db.files.get(full) : wanted(full)))?.data ?? null
  }
  const parsed = async <T>(p: Promise<unknown>, parse: (v: unknown) => T): Promise<T | null> => {
    const v = await p
    return v == null ? null : parse(v)
  }
  const timingOf = async (book: { id: string; sample: boolean; chapters: string[] }, audioId: string, onlyHere = false) => {
    const packs = await Promise.all(
      book.chapters.map((c) => {
        const pack = parsed(read(book, `timing/${audioId}/${c}.json`, onlyHere), (v) => timingPack.parse(v))
        return onlyHere ? fallback(pack, null, readLater) : pack
      }),
    )
    return packs.filter((p) => p !== null)
  }
  const loadExplanations = async (book: StoredBook, chapters: string[], keepText = false): Promise<Explanations> => {
    const explainLang = book.explainLang
    let failed = false
    const load = async <T>(work: Promise<T>, empty: T): Promise<T> => {
      if (!keepText) return work
      const result = await attempt(work, readLater)
      if (result.ok) return result.value
      failed = true
      return empty
    }
    const packOf = async (chapter: string) => {
      const pack = await parsed(read(book, `explain/${explainLang}/${chapter}.json`), (v) => explainPack.parse(v))
      if (book.sample && (!pack?.sentences.length || pack.chapter !== chapter || pack.sentences.some((s) => s.state !== 'done' || !s.translation))) throw new Error('content.missing')
      return pack
    }
    const rowsOf = async (chapter: string) =>
      db.explains
        .where('key')
        .startsWith(explainPrefix(book.id, explainLang, chapter))
        .toArray()
    const [packs, rows] = await Promise.all([Promise.all(chapters.map((c) => load(packOf(c), null))), Promise.all(chapters.map((c) => load(rowsOf(c), [])))])
    const result: Explanations = { explainLang, explain: packs.filter((p) => p !== null), rows: Object.fromEntries(chapters.map((c, i) => [c, rows[i] ?? []])) }
    if (failed) result.explanationState = 'failed'
    return result
  }
  const loadText: ContentStore['loadText'] = (book, chapters) => Promise.all(chapters.map(async (c) => parseTextPackFast(await read(book, `text/${c}.json`))))
  const loadChapters: ContentStore['loadChapters'] = async (book, chapters) => {
    const [text, explanations] = await Promise.all([loadText(book, chapters), loadExplanations(book, chapters, true)])
    return { text, ...explanations }
  }
  return {
    samples: () => readSample('index.json') as Promise<SampleIndex>,
    examples: (lang) => readSample(`lookup.${lang}.json`),
    async load(book) {
      const [list, timing] = await Promise.all([book.sample ? null : parsed(read(book, 'outline.json', true), (v) => parseOutlineFast(v)), book.audio ? timingOf(book, book.audio.id, true) : []])
      if (!book.sample && !list) throw new Error('content.missing')
      const chapters = list ? { text: [], explain: [], rows: {}, explainLang: book.explainLang } : await loadChapters(book, book.chapters)
      return { outline: list, ...chapters, timing: book.audio ? { [book.audio.id]: timing } : {} }
    },
    loadChapters,
    loadExplanations,
    loadText,
    loadFind: (book, chapter) => parsed(read({ id: book.id, sample: false }, `find/${chapter}.json`), (v) => findPack.parse(v)),
    loadTiming: timingOf,
    async put(path, data) {
      await db.files.put({ path, data })
    },
    async putAll(files) {
      await db.files.bulkPut(Object.entries(files).map(([path, data]) => ({ path, data })))
    },
    read: async (path) => (await wanted(path))?.data ?? null,
    file: blob,
    has: async (path) => (await db.files.where('path').equals(path).count()) > 0,
    list: (prefix) => db.files.where('path').startsWith(prefix).primaryKeys(),
    bring: (prefix) => cloud.need(cloud.under(prefix)),
    clearPieces: async (keep) => void (await db.pieces.filter((p) => !keep(bookOf(p.path) ?? '')).delete()),
    remove: (paths) => db.files.bulkDelete(paths),
    async imageUrl(bookId, file) {
      const path = `books/${bookId}/assets/${file}`
      const found = asBlob(await wanted(path))
      return found && URL.createObjectURL(found)
    },
    async putFile(path, file) {
      await saveBlob(file, (data, type) => db.files.put({ path, data, type }))
    },
    async putImport(id, file, outline, signal) {
      // WebKit 不接受 Blob 时，在事务外读成字节再重试，避免等待文件期间事务提前结束。
      await saveBlob(file, (data, type) =>
        db.transaction('rw', db.files, async () => {
          signal?.throwIfAborted()
          await db.files.put({ path: `books/${id}/source`, data, type })
          await db.files.put({ path: `books/${id}/outline.json`, data: outline })
          signal?.throwIfAborted()
        }),
      )
    },
    async audioUrl(book, file, localUrl = (data) => URL.createObjectURL(data)) {
      if (file.startsWith('audio/')) {
        const path = `books/${book.id}/${file}`
        const found = await blob(path)
        // 没有下载的，边下边听
        if (!found) return cloud.listen(path)
        const session = cloud
        // Safari 按写明的格式放，不自己认。从“文件”里选的 M4B 常常没有写，或者写的是它不认识的。
        const type = (await fallback(soundTypeIn(found), null, readLater)) ?? (found.type.startsWith('audio/') ? found.type : 'audio/mpeg')
        return localUrl(type === found.type ? found : found.slice(0, found.size, type), async () => (session === cloud ? session.listen(path, found.size) : null))
      }
      return book.sample ? `${SAMPLES}/${book.id}/${file}` : null
    },
  }
}
/** 三种语言随页面一起装好。第一次断网切换时也不依赖浏览器的 HTTP 缓存。 */
async function bundledSample(path: string): Promise<unknown> {
  const files = import.meta.glob('./samples/**/*.json', { eager: true, import: 'default' })
  const pack = files[`./samples/${path}`]
  if (!pack) throw new Error('content.missing')
  return pack
}
