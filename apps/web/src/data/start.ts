import { NATIVE } from '@yuibook/languages'
import { type BookRecord, bookRecord, favoriteRecord } from '@yuibook/shared'
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie'
import type { SampleBook, SampleIndex } from './content/index.ts'
import { openDatabase, type Write } from './db/index.ts'
import { contentStore, dataStore, getData, loadAround } from './index.ts'
import type { Library } from './library.ts'
import { grammarDraft, sentenceDraft, wordDraft } from './queries/favorites.ts'
import { firstChapter, positionOf, recentBooks } from './queries/shelf.ts'
import { useSettings } from './settings.ts'

export const sampleRecord = (b: SampleBook, order = 0): BookRecord =>
  bookRecord.parse({
    id: b.id,
    updatedAt: 0,
    title: b.title,
    section: b.section ?? '',
    author: b.author,
    lang: b.lang,
    explainLang: NATIVE,
    chapters: b.chapters,
    look: b.look,
    cover: { kind: 'art' },
    audio: b.audio ?? null,
    sample: true,
    addedAt: order,
  })

let samples: SampleIndex | null = null
const readSamples = async (): Promise<SampleIndex> => {
  samples ??= await contentStore.samples()
  return samples
}
/** 示例书原来的样子，恢复原样时用 */
export const originalOf = async (bookId: string): Promise<BookRecord | null> => {
  const found = (await readSamples()).books.find((b) => b.id === bookId)
  return found ? sampleRecord(found) : null
}

/** 示例收藏：让第一次打开的人看得到收藏长什么样 */
export function sampleFavorites(index: SampleIndex, library: Library, now: number): Write[] {
  const tags = index.tags.map((name, order) => ({ id: `sample-tag-${order}`, v: 1 as const, updatedAt: now, name, order }))
  const writes: Write[] = tags.map((record) => ({ collection: 'tags', id: record.id, record }))
  index.favorites.forEach((f, n) => {
    const book = library.book(f.book)
    const at = book?.indexOf(f.sentence) ?? -1
    const s = book?.sentences[at]
    if (!book || !s) return
    const place = { book, index: at }
    const word = s.words.find((w) => w.lemma === f.lemma)
    const point = s.grammar.find((g) => g.id === f.grammar)
    const draft = f.kind === 'sentence' ? sentenceDraft(place) : f.kind === 'word' ? word && wordDraft(library, place, word) : point && grammarDraft(place, point)
    if (!draft) return
    const mine = tags.filter((t) => f.tags.includes(t.name)).map((t) => t.id)
    const record = favoriteRecord.parse({ ...draft, tags: mine, updatedAt: now, createdAt: now - n * 60_000, sample: true })
    writes.push({ collection: 'favorites', id: record.id, record })
    if (f.note) writes.push({ collection: 'notes', id: record.id, record: { id: record.id, v: 1, updatedAt: now, text: f.note } })
  })
  return writes
}

/** 打开本机数据。第一次用时放上六本示例书和一些示例收藏 */
export async function startData(): Promise<void> {
  await dataStore.open(await openDatabase('yuibook', getRxStorageDexie()))
  const first = dataStore.getState().records.books.size === 0
  if (first) {
    const index = await readSamples()
    dataStore.write(index.books.map((b, i) => ({ collection: 'books', id: b.id, record: sampleRecord(b, i) })))
  }
  await dataStore.loadContent(contentStore)
  if (first) dataStore.write(sampleFavorites(await readSamples(), dataStore.getState().library, Date.now()))
  dataStore.subscribe((s, old) => {
    if (s.records.progress !== old.records.progress) for (const [id, p] of s.records.progress) if (p !== old.records.progress.get(id)) void loadPosition(id)
  })
  // 摊在书架上的那一本先读好，其余最近读过的随后
  const recent = [getData().library.book(useSettings.getState().openBookId), ...recentBooks(getData())].flatMap((b) => (b ? [b.id] : [])).slice(0, RECENT)
  const [now, ...rest] = recent
  if (now) await loadPosition(now)
  void rest.reduce((before, id) => before.then(() => loadPosition(id)), Promise.resolve())
}
const RECENT = 4
/** 读到的那一章和它前后的正文。朗读和书架上的那一段都要用 */
export async function loadPosition(bookId: string): Promise<void> {
  const book = getData().library.book(bookId)
  if (!book) return
  const at = positionOf(getData(), book)
  const chapter = at < 0 ? firstChapter(book) : book.chapterAt(at)
  if (chapter) await loadAround(bookId, chapter.index).catch(() => undefined)
}
/** 别的标签页加了书，把它的内容也读进来 */
export const loadMissingContent = (): Promise<void> => dataStore.loadContent(contentStore)
