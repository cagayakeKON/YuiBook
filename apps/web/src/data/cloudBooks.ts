import { type BookRecord, bookOf, textPack } from '@yuibook/shared'
import { background } from '../errors.ts'
import { movedId, moveSentences, movesBetween } from './commands/moved.ts'
import { cleanablePictures } from './commands/pictures.ts'
import { cloud } from './content/cloud.ts'
import { withFiles } from './content/files.ts'
import { type ExplainRow, explainKey } from './explains/index.ts'
import { contentStore, dataStore, explainTable, finder, getData, refreshEditedTokens, run } from './index.ts'
import { readLater, syncLater } from './notices.ts'
import type { SyncPorts } from './sync/index.ts'

const recordOf = (path: string): BookRecord | undefined => getData().records.books.get(bookOf(path) ?? '')
const isLive = (bookId: string): boolean => getData().records.books.get(bookId)?.removedAt === null
/** 现在的录音用着这个文件。说明时间的、识别结果，跟着录音走 */
const isOfAudio = ({ audio }: BookRecord, folder: string, name: string): boolean => (folder === 'audio' || folder === 'heard' || folder === 'asked' ? audio?.file === `audio/${name}` : audio?.id === name.replace(/\.lrc$/, ''))
function isUsed(path: string): boolean {
  if (path.startsWith('answers/')) return !cleanablePictures(getData(), [path]).length
  const book = recordOf(path)
  const [, , folder = '', name = ''] = path.split('/')
  if (!book || book.removedAt !== null || folder === 'speech') return false
  return ['audio', 'timing', 'lyrics', 'heard', 'asked'].includes(folder) ? isOfAudio(book, folder, name) : true
}

/** 对得最准的时间留下：和录音对齐过的，来自歌词的，按长短估计的 */
const TIMED = ['estimate', 'lyrics', 'align']
const isBetter = (mine: unknown, theirs: unknown): boolean => {
  const rank = (pack: unknown) => TIMED.indexOf((pack as { by?: string } | null)?.by ?? '')
  return rank(mine) > rank(theirs)
}
/** 正文以先传上去的为准。两台设备分句不一样时，这边记着的位置、解释、朗读都挪到对应的句子 */
async function takeText(path: string, mine: unknown, theirs: unknown): Promise<void> {
  const [from, to] = [textPack.safeParse(mine), textPack.safeParse(theirs)]
  const bookId = bookOf(path)
  if (!from.success || !to.success || !bookId) return
  const moves = movesBetween(from.data, to.data)
  if (!moves.size) return refreshEditedTokens(bookId, to.data)
  const { chapter } = to.data
  const swap = <R extends { key: string }>(rows: R[], next: (row: R) => R): [string[], R[]] => [rows.map((r) => r.key), rows.map(next)]
  await withFiles((db) =>
    db.transaction('rw', db.explains, db.sounds, db.files, async () => {
      const explains = await db.explains
        .where('key')
        .startsWith(`${bookId}/`)
        .filter((r) => movedId(moves, r.sentenceId) !== r.sentenceId)
        .toArray()
      const [old, moved] = swap<ExplainRow>(explains, (r) => {
        const id = movedId(moves, r.sentenceId)
        return { ...r, sentenceId: id, key: explainKey(bookId, r.native, { id, text: r.text, tokenHash: r.tokenHash }) }
      })
      await db.explains.bulkDelete(old)
      await db.explains.bulkPut(moved)
      const sounds = await db.sounds
        .where('key')
        .startsWith(`s/${bookId}/`)
        .filter((r) => moves.has(r.key.split('/').at(-1) ?? ''))
        .toArray()
      const [quiet, said] = swap(sounds, (r) => ({ ...r, key: r.key.replace(/[^/]+$/, (id) => movedId(moves, id)) }))
      await db.sounds.bulkDelete(quiet)
      await db.sounds.bulkPut(said)
      // 时间是这台设备按自己的分句记的
      const timed = await db.files
        .where('path')
        .startsWith(`books/${bookId}/timing/`)
        .filter((f) => f.path.endsWith(`/${chapter}.json`))
        .toArray()
      const rename = (all: Record<string, number> = {}) => Object.fromEntries(Object.entries(all).map(([id, at]) => [movedId(moves, id), at]))
      await db.files.bulkPut(timed.map((f) => ({ ...f, data: { ...(f.data as object), starts: rename((f.data as { starts?: Record<string, number> }).starts), ends: rename((f.data as { ends?: Record<string, number> }).ends) } })))
    }),
  )
  // 缓存写失败会重试，本次不能提前移动进度、书签和原文修改。
  run(moveSentences({ bookId, moves: Object.fromEntries(moves), theirs: to.data }))
  refreshEditedTokens(bookId, to.data)
}

/** 读进内存的那些重新读一遍：目录、时间、已经打开的几章。一次换掉，不会闪 */
async function reload(bookId: string): Promise<void> {
  const record = getData().records.books.get(bookId)
  const now = getData().content.get(bookId)
  if (!record || !now) return
  const chapters = now.text.map((p) => p.chapter)
  const fresh = await contentStore.load(record)
  dataStore.setContent([[bookId, record.sample ? { ...now, timing: fresh.timing } : { ...fresh, ...(await contentStore.loadChapters(record, chapters)) }]])
}
/** 录音在本机，或者在云端能边下边听 */
const canHear = async ({ id, audio }: BookRecord): Promise<boolean> => !!audio && (cloud.has(`books/${id}/${audio.file}`) || (await contentStore.has(`books/${id}/${audio.file}`)))

/** 别的设备加的书：目录很小，马上拿来，书就在书架上了，点开就能读。配了录音的，每句的时间也拿来 */
async function lookForBooks(): Promise<void> {
  const { records, content } = getData()
  const again: string[] = []
  for (const book of records.books.values()) {
    if (book.removedAt !== null) continue
    const here = content.get(book.id)
    const wanted: string[] = here || book.sample ? [] : cloud.under(`books/${book.id}/outline.json`)
    if (!here && !wanted.length && !book.sample) continue
    const { audio } = book
    const timed = !audio?.id.startsWith('user') || !!here?.timing[audio.id]?.length
    if (audio && !timed && (await canHear(book))) {
      wanted.push(...cloud.under(`books/${book.id}/timing/${audio.id}/`))
      if (here && (wanted.length || (await contentStore.list(`books/${book.id}/timing/${audio.id}/`)).length)) again.push(book.id)
    }
    // 连不上就下次再说
    await background(() => cloud.need(wanted), syncLater)
  }
  await dataStore.loadContent(contentStore)
  for (const id of again) await background(reload(id), readLater)
}
let looking: Promise<void> | null = null
let lookAgain = false
/** 一次只做一遍。做的时候又有变化，做完再看一遍 */
export function findCloudBooks(): Promise<void> {
  lookAgain = true
  looking ??= (async () => {
    while (lookAgain) {
      lookAgain = false
      await lookForBooks()
    }
  })().finally(() => {
    looking = null
  })
  return looking
}

/** 换掉了的文件，内存里也有的才要重新读 */
function onFiles(paths: readonly string[]): void {
  const books = new Set<string>()
  for (const path of paths) {
    const [top, id = '', folder = '', name = '', last = ''] = path.split('/')
    const now = getData().content.get(id)
    if (top !== 'books' || !now) continue
    if (folder === 'find') finder.forget(id)
    const isRead = folder === 'text' && now.text.some((p) => `${p.chapter}.json` === name)
    const isTimed = folder === 'timing' && now.timing[name]?.some((p) => `${p.chapter}.json` === last)
    if (isRead || isTimed || folder === 'outline.json') books.add(id)
  }
  for (const id of books) void background(reload(id), readLater)
}

/** 同步文件和一行一行的东西时，要问记录和内容的几件事 */
export const syncPorts: SyncPorts = {
  isLive,
  isUsed,
  async keepsMine(path, mine, theirs) {
    const folder = path.split('/')[2]
    if (folder === 'timing') return isBetter(mine, await theirs())
    if (folder === 'text') await takeText(path, mine, await theirs())
    return false
  },
  nameOf: (path) => recordOf(path)?.audio?.name,
  onRows(name, put, gone) {
    if (name === 'explains') explainTable.arrived({ put: put as unknown as ExplainRow[], gone })
  },
  onFiles,
  onDone: () => void background(findCloudBooks, syncLater),
}
