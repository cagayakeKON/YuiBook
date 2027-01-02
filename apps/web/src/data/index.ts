import { editId, type TextPack } from '@yuibook/shared'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { background } from '../errors.ts'
import { createCleanup } from './commands/cleanup.ts'
import { type Call, createRunner, type Undo } from './commands/core.ts'
import { fillFavorites } from './commands/favorites.ts'
import { refreshSentenceTokens } from './commands/sentences.ts'
import { CONTENT_DB, createContentStore } from './content/index.ts'
import { gather } from './explains/gather.ts'
import { createExplainTable } from './explains/index.ts'
import { createFinder } from './find.ts'
import { createJobTable } from './jobs/index.ts'
import type { Book, Chapter } from './library.ts'
import { readLater } from './notices.ts'
import { unfilled } from './queries/favorites.ts'
import { recentBooks } from './queries/shelf.ts'
import { useSettings } from './settings.ts'
import { createSoundTable } from './sounds/index.ts'
import { nameHere } from './space.ts'
import { createDataStore, type DataState } from './store.ts'
import { createLedger } from './usage/index.ts'

export { setBackgroundPlayback, useBackgroundPlayback } from './backgroundPlayback.ts'
export * from './commands/bookmarks.ts'
export * from './commands/books.ts'
export type { Undo } from './commands/core.ts'
export * from './commands/favorites.ts'
export * from './commands/lookups.ts'
export * from './commands/moved.ts'
export * from './commands/sentences.ts'
export * from './commands/settings.ts'
export { cloud } from './content/cloud.ts'
export type { BookContent } from './content/index.ts'
export * from './explained.ts'
export * from './explains/index.ts'
export * from './favoriteColumns.ts'
export { type Found, findSentences, readPassages } from './find.ts'
export { closeNativeHandoffDb, deleteNativeHandoff, findNativeHandoffByBusinessId, getNativeHandoff, HANDOFF_SCHEMA_VERSION, type ItemSettlement, type NativeHandoffKind, type NativeHandoffPhase, type NativeHandoffRow, saveNativeHandoff } from './jobs/handoff.ts'
export type { Activity, Job, JobKind, JobState, JobTable } from './jobs/index.ts'
export { flushLastPages, keepLastPage, type LastPage, lastPageOf } from './lastPage.ts'
export { keepLastPicture, lastPictureOf, type PicturePlace } from './lastPicture.ts'
export type { Book, Chapter, ChapterBlock, DictionaryEntry, Library, Place, Recording, Sentence, Timeline } from './library.ts'
export { timingOf, wordKey, wordText } from './library.ts'
export * from './queries/bookmarks.ts'
export * from './queries/example.ts'
export * from './queries/face.ts'
export * from './queries/favoriteForm.ts'
export * from './queries/favorites.ts'
export * from './queries/results.ts'
export * from './queries/segments.ts'
export * from './queries/shelf.ts'
export { appearance, chooseReaderImmersive, type Paper, readerLayers, readerPaper, useReaderImmersive } from './readerPaper.ts'
export { firstRecordingHint } from './recordingHint.ts'
export * from './settings.ts'
export * from './sounds/index.ts'
export { nameHere, SPACE, spaces } from './space.ts'
export type { DataState } from './store.ts'
export * from './text.ts'
export * from './usage/index.ts'
export * from './usage/report.ts'
export { setWordColumns, useWordColumns, type WordColumns } from './wordColumns.ts'

export const dataStore = createDataStore()
// 这一项决定一句里有哪些词，所以不是画面自己看，而是由资料库换
dataStore.setRecut(useSettings.getState().recut)
useSettings.subscribe((s) => dataStore.setRecut(s.recut))
export const contentStore = createContentStore(CONTENT_DB)
export const finder = createFinder(contentStore)
export const jobTable = createJobTable(nameHere('yuibook-jobs'))
/** 下载到一半的段，只留还在下载的书的 */
export const clearPieces = contentStore.clearPieces
export const soundTable = createSoundTable(CONTENT_DB)
export const explainTable = createExplainTable(CONTENT_DB)
export const ledger = createLedger(nameHere('yuibook-usage'))
export const cleanup = createCleanup(dataStore, explainTable.arrived)
const runner = createRunner(dataStore)
/** 执行一个改动，返回撤销它的函数 */
export const run = (call: Call): Undo => runner(call)
export const getData = (): DataState => dataStore.getState()
/** 只把有手改且实际换过分词的句子交给命令，正常导入不再遍历词。 */
export function refreshEditedTokens(bookId: string, text: TextPack) {
  const edits = getData().records.edits
  if (!edits.size) return
  const sentences = text.sentences.filter((s) => edits.get(editId(bookId, s.id))?.pieces.some((p) => p.id === s.id && p.sourceTokenHash && p.sourceTokenHash !== s.tokenHash && p.text === s.text))
  if (sentences.length) run(refreshSentenceTokens({ bookId, sentences }))
}
const explains = gather((change) => {
  dataStore.applyExplains(change)
  // 收藏时还没有解释的，现在补上
  const list = unfilled(getData(), new Set(change.put.map((r) => r.bookId)))
  if (list.length) run(fillFavorites({ list }))
}, 400)
explainTable.onChange(explains.add)
/** 刚存好的解释马上放到画面上，不再攒着 */
export const showExplains = explains.now
/** 把几章的正文读进来 */
export const loadChapters = (bookId: string, chapters: readonly string[]): Promise<void> => dataStore.loadChapters(contentStore, bookId, chapters)
let neighborTimer: ReturnType<typeof setTimeout> | undefined
let neighborSerial = 0
/** 取消尚未开始的邻章预取（返回书架、切换章节或开始高优先交互时让位） */
export function cancelNeighborLoads(): void {
  neighborSerial++
  clearTimeout(neighborTimer)
  neighborTimer = undefined
}
/** 读这一章，前后各准备一章，翻过去时不用等；邻章延迟预取，避免抢占首屏或立即交互 */
export async function loadAround(bookId: string, index: number, { immediateNeighbors = false } = {}): Promise<void> {
  const { chapters } = getData().library.book(bookId) ?? { chapters: [] }
  const idsOf = (list: (Chapter | undefined)[]) => list.flatMap((c) => (c ? [c.id] : []))
  const neighbors = idsOf([chapters[index + 1], chapters[index - 1]])
  const mine = ++neighborSerial
  clearTimeout(neighborTimer)
  neighborTimer = undefined
  await loadChapters(bookId, idsOf([chapters[index]]))
  if (!neighbors.length || mine !== neighborSerial) return
  const runNeighbors = () => {
    if (mine !== neighborSerial) return
    void background(loadChapters(bookId, neighbors), readLater)
  }
  if (immediateNeighbors) runNeighbors()
  else neighborTimer = setTimeout(runNeighbors, 380)
}

/** 从本机数据里取要用的那一部分，变了才重画 */
export const useData = <T>(select: (state: DataState) => T): T => useStore(dataStore, select)
/** 每次都会算出新数组或新对象的，用这个 */
export const useDataShallow = <T>(select: (state: DataState) => T): T => useStore(dataStore, useShallow(select))
/** 摊开在书架上的那一本。没有就是最近读的，再没有就是第一本 */
export function useCurrentBook(): Book | undefined {
  const id = useSettings((s) => s.openBookId)
  return useData((s) => s.library.book(id) ?? recentBooks(s)[0] ?? s.library.books[0])
}
export { cleanablePictures, holdPictures } from './commands/pictures.ts'
