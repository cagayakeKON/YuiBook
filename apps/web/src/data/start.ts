import { isNativeLang, matchNativeLanguage, NATIVE } from '@yuibook/languages'
import { type BookRecord, bookRecord, type DeviceKind, favoriteRecord } from '@yuibook/shared'
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie'
import { background } from '../errors.ts'
import { findCloudBooks, syncPorts } from './cloudBooks.ts'
import type { SampleBook, SampleIndex } from './content/index.ts'
import { type Database, type Key, openDatabase, type Records, type Write } from './db/index.ts'
import { contentStore, dataStore, getData, loadAround } from './index.ts'
import type { Library } from './library.ts'
import { readLater, syncLater } from './notices.ts'
import { grammarDraft, sentenceDraft, wordDraft } from './queries/favorites.ts'
import { firstChapter, positionOf, recentBooks } from './queries/shelf.ts'
import { nativeLang, screenOf, setSettings, useSettings } from './settings.ts'
import { followSettings } from './settingsSync.ts'
import { nameHere, verifySpace } from './space.ts'
import { onArrive, openSync } from './sync/index.ts'

export const sampleRecord = (b: SampleBook, order = 0): BookRecord =>
  bookRecord.parse({
    id: b.id,
    updatedAt: 0,
    title: b.title,
    section: b.section ?? '',
    author: b.author,
    lang: b.lang,
    explainLang: nativeLang(),
    chapters: b.chapters,
    look: b.look,
    cover: { kind: 'art' },
    audio: b.audio ?? null,
    sample: true,
    addedAt: order,
  })

const SAMPLE_TAG = 'sample-tag-'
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

/** 示例收藏：让第一次打开的人看得到收藏长什么样。时间都是 0：在一台设备上删掉了，另一台新装的不会把它带回来 */
export function sampleFavorites(index: SampleIndex, library: Library): Write[] {
  const tags = index.tags.map((name, order) => ({ id: `${SAMPLE_TAG}${order}`, v: 1 as const, updatedAt: 0, name, order }))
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
    const record = favoriteRecord.parse({ ...draft, tags: mine, updatedAt: 0, createdAt: 0 - n, sample: true })
    writes.push({ collection: 'favorites', id: record.id, record })
    if (f.note) writes.push({ collection: 'notes', id: record.id, record: { id: record.id, v: 1, updatedAt: 0, text: f.note } })
  })
  return writes
}

/** 以前的示例写的是安装的时间，改成 0。用户动过的已经不是那个时间了，不改 */
export function resetSamples({ favorites, tags, notes }: Records): Write[] {
  const old = [...favorites.values()].filter((f) => f.sample && f.updatedAt > 0)
  const installed = new Set(old.map((f) => f.updatedAt))
  return [
    ...old.map((f): Write => ({ collection: 'favorites', id: f.id, record: { ...f, updatedAt: 0 } })),
    ...[...tags.values()].filter((t) => t.id.startsWith(SAMPLE_TAG) && installed.has(t.updatedAt)).map((t): Write => ({ collection: 'tags', id: t.id, record: { ...t, updatedAt: 0 } })),
    ...old.flatMap((f): Write[] => {
      const note = notes.get(f.id)
      return note && installed.has(note.updatedAt) ? [{ collection: 'notes', id: note.id, record: { ...note, updatedAt: 0 } }] : []
    }),
  ]
}

/** 从来没有存过的。删掉的留着删掉的时间，不算 */
async function neverHad<K extends Key>(db: Database, wanted: K[]): Promise<K[]> {
  const had = new Set((await db.read(wanted)).filter((w) => w.record || w.at !== undefined).map((w) => `${w.collection}/${w.id}`))
  return wanted.filter((w) => !had.has(`${w.collection}/${w.id}`))
}

/** 打开本机数据。第一次用时放上六本示例书和一些示例收藏 */
export async function startData(device: DeviceKind): Promise<void> {
  await verifySpace()
  const db = await openDatabase(nameHere('yuibook'), getRxStorageDexie())
  await dataStore.open(db)
  const first = dataStore.getState().records.books.size === 0
  // 先记在本机，再开始监听修改。空白访客不会因自动选择而多出需要带入账号的设置。
  if (!isNativeLang(useSettings.getState().nativeLang)) {
    setSettings({ nativeLang: first ? matchNativeLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]) : NATIVE })
  }
  followSettings(screenOf(device))
  dataStore.write(resetSamples(dataStore.getState().records))
  if (first) {
    const index = await readSamples()
    dataStore.write(index.books.map((b, i) => ({ collection: 'books', id: b.id, record: sampleRecord(b, i) })))
  }
  await dataStore.loadContent(contentStore)
  // 标签是最后存的。没有它，就是第一次打开还没有存完就离开了，把没有的补上
  if (first || (await neverHad(db, [{ collection: 'tags', id: `${SAMPLE_TAG}0` }])).length) dataStore.write(await neverHad(db, sampleFavorites(await readSamples(), dataStore.getState().library)))
  dataStore.subscribe((s, old) => {
    if (s.records.progress !== old.records.progress) for (const [id, p] of s.records.progress) if (p !== old.records.progress.get(id)) void loadPosition(id)
  })
  // 摊在书架上的那一本先读好当前章，其余最近读过的延迟到启动空闲后再准备，避免抢占刚启动就点封面
  const recent = [getData().library.book(useSettings.getState().openBookId), ...recentBooks(getData())].flatMap((b) => (b ? [b.id] : [])).slice(0, RECENT)
  const [now, ...rest] = recent
  if (now) await loadPosition(now, { neighbors: false })
  if (now || rest.length) {
    setTimeout(() => {
      const queue = [...(now ? [now] : []), ...rest]
      void queue.reduce((before, id) => before.then(() => loadPosition(id)), Promise.resolve())
    }, 650)
  }
  // 别的设备加的书，正文也在这台设备上的，马上能读
  onArrive(async (writes, already) => {
    await background(dataStore.look(already), readLater)
    if ([...writes, ...already].some((w) => w.collection === 'books')) await background(findCloudBooks, syncLater)
  })
  openSync(db, syncPorts)
}
const RECENT = 4
/** 读到的那一章和它前后的正文。朗读和书架上的那一段都要用 */
export async function loadPosition(bookId: string, { neighbors = true } = {}): Promise<void> {
  const book = getData().library.book(bookId)
  if (!book) return
  const at = positionOf(getData(), book)
  const chapter = at < 0 ? firstChapter(book) : book.chapterAt(at)
  if (!chapter) return
  if (neighbors) await background(loadAround(bookId, chapter.index), readLater)
  else await background(dataStore.loadChapters(contentStore, bookId, [chapter.id]), readLater)
}
/** 别的标签页加了书，把它的内容也读进来 */
export const loadMissingContent = (): Promise<void> => dataStore.loadContent(contentStore)
