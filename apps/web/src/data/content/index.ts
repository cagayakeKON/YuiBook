import type { BookLook, ExplainPack, FindPack, Outline, TextPack, TimingPack } from '@yuibook/shared'
import { explainPack, findPack, outline, textPack, timingPack } from '@yuibook/shared'
import { type ExplainRow, explainPrefix } from '../explains/row.ts'
import { Files } from './files.ts'

export { CONTENT_DB } from './files.ts'

/** 处理好的内容，按章存成文件。自带的示例书从应用里读，自己导入的存在本机 */
export interface BookContent {
  /** 示例书没有，一次全部读进来 */
  outline: Outline | null
  /** 已经读进来的章 */
  text: TextPack[]
  explain: ExplainPack[]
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
export interface ContentStore {
  samples(): Promise<SampleIndex>
  /** 查询的例子，按母语分 */
  examples(lang: string): Promise<unknown>
  /** 打开应用时读：有目录的只读目录，正文以后用 loadChapters 取 */
  load(book: StoredBook & { chapters: string[]; audio: { id: string } | null }): Promise<BookContent>
  loadChapters(book: StoredBook, chapters: string[]): Promise<Pick<BookContent, 'text' | 'explain'> & { rows: Record<string, ExplainRow[]> }>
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
  /** 存过的文件，例如原来的 EPUB */
  file(path: string): Promise<Blob | null>
  has(path: string): Promise<boolean>
  /** 以这几个字开头的文件有哪些 */
  list(prefix: string): Promise<string[]>
  remove(paths: string[]): Promise<void>
  /** 书里的图片，可以直接放进 img */
  imageUrl(bookId: string, file: string): Promise<string | null>
  /** 录音 */
  putFile(path: string, file: Blob): Promise<void>
  /** 录音的地址，可以直接交给播放器 */
  audioUrl(book: { id: string; sample: boolean }, file: string): Promise<string | null>
}

const SAMPLES = `${import.meta.env?.BASE_URL ?? '/'}samples`
export const sampleCover = (bookId: string): string => `${SAMPLES}/${bookId}/cover.webp`

export function createContentStore(name: string, readSample: (path: string) => Promise<unknown> = fetchSample): ContentStore {
  const db = new Files(name)
  const blob = async (path: string): Promise<Blob | null> => {
    const { data, type = '' } = (await db.files.get(path)) ?? {}
    if (data instanceof Blob) return data
    return data instanceof ArrayBuffer ? new Blob([data], { type }) : null
  }
  const read = async (book: { id: string; sample: boolean }, path: string) => {
    if (book.sample && !path.startsWith('timing/user')) return readSample(`${book.id}/${path}`)
    return (await db.files.get(`books/${book.id}/${path}`))?.data ?? null
  }
  const optional = async <T>(p: Promise<unknown>, parse: (v: unknown) => T): Promise<T | null> => {
    const v = await p.catch(() => null)
    return v ? parse(v) : null
  }
  const loadTiming: ContentStore['loadTiming'] = async (book, audioId) => {
    const packs = await Promise.all(book.chapters.map((c) => optional(read(book, `timing/${audioId}/${c}.json`), (v) => timingPack.parse(v))))
    return packs.filter((p) => p !== null)
  }
  /** 读不出来不要紧，当成还没有解释过 */
  const rowsOf = async (book: StoredBook, chapter: string): Promise<ExplainRow[]> => {
    try {
      return await db.explains
        .where('key')
        .startsWith(explainPrefix(book.id, book.explainLang, chapter))
        .toArray()
    } catch {
      return []
    }
  }
  const loadText: ContentStore['loadText'] = (book, chapters) => Promise.all(chapters.map(async (c) => textPack.parse(await read(book, `text/${c}.json`))))
  const loadChapters: ContentStore['loadChapters'] = async (book, chapters) => {
    const [text, explain] = await Promise.all([loadText(book, chapters), Promise.all(chapters.map((c) => optional(read(book, `explain/${book.explainLang}/${c}.json`), (v) => explainPack.parse(v))))])
    const found = await Promise.all(chapters.map((c) => rowsOf(book, c)))
    return { text, explain: explain.filter((p) => p !== null), rows: Object.fromEntries(chapters.map((c, i) => [c, found[i] ?? []])) }
  }
  return {
    samples: () => readSample('index.json') as Promise<SampleIndex>,
    examples: (lang) => readSample(`lookup.${lang}.json`),
    async load(book) {
      const [list, timing] = await Promise.all([book.sample ? null : optional(read(book, 'outline.json'), (v) => outline.parse(v)), book.audio ? loadTiming(book, book.audio.id) : []])
      const chapters = list ? { text: [], explain: [], rows: {} } : await loadChapters(book, book.chapters)
      return { outline: list, ...chapters, timing: book.audio ? { [book.audio.id]: timing } : {} }
    },
    loadChapters,
    loadText,
    loadFind: (book, chapter) => optional(read({ id: book.id, sample: false }, `find/${chapter}.json`), (v) => findPack.parse(v)),
    loadTiming,
    async put(path, data) {
      await db.files.put({ path, data })
    },
    async putAll(files) {
      await db.files.bulkPut(Object.entries(files).map(([path, data]) => ({ path, data })))
    },
    read: async (path) => (await db.files.get(path))?.data ?? null,
    file: blob,
    has: async (path) => (await db.files.where('path').equals(path).count()) > 0,
    list: (prefix) => db.files.where('path').startsWith(prefix).primaryKeys(),
    remove: (paths) => db.files.bulkDelete(paths),
    async imageUrl(bookId, file) {
      const found = await blob(`books/${bookId}/assets/${file}`)
      return found && URL.createObjectURL(found)
    },
    async putFile(path, file) {
      // Safari 的无痕窗口存不了 Blob，只能存成一整块数据。平时用 Blob，几百 MB 的录音不用整个读进内存
      await db.files.put({ path, data: file }).catch(async () => db.files.put({ path, data: await file.arrayBuffer(), type: file.type }))
    },
    async audioUrl(book, file) {
      if (file.startsWith('audio/')) {
        const found = await blob(`books/${book.id}/${file}`)
        return found && URL.createObjectURL(found)
      }
      return book.sample ? `${SAMPLES}/${book.id}/${file}` : null
    },
  }
}
async function fetchSample(path: string): Promise<unknown> {
  const r = await fetch(`${SAMPLES}/${path}`)
  if (!r.ok) throw new Error('content.missing')
  return r.json()
}
