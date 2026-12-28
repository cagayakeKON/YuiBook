import { bookOf, type CloudSpace, cloudSpace, fileSaved, filesDropped, filesPulled, pulled, pushed, type Rung, rowsPulled, rowsPushed, shelvesChanged } from '@yuibook/shared'
import { liveQuery } from 'dexie'
import { create } from 'zustand'
import { background } from '../../errors.ts'
import { connectCloud } from '../content/cloud.ts'
import { CONTENT_DB, Files } from '../content/files.ts'
import type { Database } from '../db/index.ts'
import { readLater, syncLater, watchFailed } from '../notices.ts'
import { nativeLang } from '../settings.ts'
import { accountHere, movedElsewhere, nameHere, SPACE, serverHere } from '../space.ts'
import { Usage } from '../usage/index.ts'
import { type Conflict, createCloudTable, type Held } from './cloudTable.ts'
import { createSync, type Ear, type Remote } from './engine.ts'
import { createFileSync, type FileSync, type FilesPorts, type FilesRemote, isForReading, orderOf, type Transfer } from './files.ts'
import { type Keeper, keepSynced, type SyncState } from './keep.ts'
import { rowKinds } from './kinds.ts'
import { createRowSync, type RowSync, type RowsEar, type RowsRemote } from './rows.ts'
import { askServer, getBytes, ServerTrouble, sendBytes, serverUrl, type Trouble, troubleOf } from './server.ts'
import { hasNativeSessionFor, sessionFor } from './session.ts'
import { openBell } from './sessionBell.ts'
import { createSyncTable } from './table.ts'

export type { Transfer } from './files.ts'
export { needsSignIn } from './keep.ts'
export type { Trouble } from './server.ts'

export const useSync = create<SyncState>(() => ({ at: null, working: false, trouble: null, waiting: 0, held: 0 }))

/** 一本书在云端的样子 */
export interface BookInCloud {
  /** 云端一共多大 */
  size: number
  /** 不在这台设备上的：路径 → 多大。原书不算，读的时候用不到 */
  away: ReadonlyMap<string, number>
}
interface CloudState {
  books: ReadonlyMap<string, BookInCloud>
  /** 太大、要排队传的：书 → 一共多大 */
  big: ReadonlyMap<string, number>
  /** 云端放不下了 */
  full: boolean
}
export const useCloud = create<CloudState>(() => ({ books: new Map(), big: new Map(), full: false }))

/** 有大图片的，慢的网络上要传一会儿 */
export const useConflicts = create<{ items: Conflict[]; choose: (item: Conflict, local: boolean) => Promise<void> }>(() => ({ items: [], choose: async () => {} }))
const PATIENCE = 60_000
/** 一段 4 MB，慢的网络上要传几分钟 */
const PART_PATIENCE = 300_000
const slowly = { patience: PATIENCE }
const query = (epoch: string | null, more: Record<string, string | number>) => new URLSearchParams({ ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, String(v)])), ...(epoch && { epoch }) })
const remote: Remote = {
  pull: (epoch, after) => askServer(pulled, 'GET', `/api/sync/pull?${query(epoch, { after })}`, undefined, slowly),
  push: (epoch, changes) => askServer(pushed, 'POST', '/api/sync/push', { epoch, changes }, slowly),
}
const rowsRemote: RowsRemote = {
  changed: (epoch, after) => askServer(shelvesChanged, 'GET', `/api/rows/changed?${query(epoch, { after })}`),
  pull: (epoch, shelf, after) => askServer(rowsPulled, 'GET', `/api/rows?${query(epoch, { shelf, after })}`, undefined, slowly),
  push: (epoch, shelf, rows) => askServer(rowsPushed, 'POST', '/api/rows/push', { epoch, shelf, rows }, slowly),
}
async function zipped(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
const partAt = (hash: string) => `/api/files/parts/${hash}`
const filesRemote: FilesRemote = {
  pull: (epoch, after) => askServer(filesPulled, 'GET', `/api/files?${query(epoch, { after })}`, undefined, slowly),
  save: (file) => askServer(fileSaved, 'POST', '/api/files/save', file, slowly),
  drop: (epoch, files) => askServer(filesDropped, 'POST', '/api/files/drop', { protocol: 2, epoch, files }, slowly),
  putPart: async (hash, bytes, zip) => (zip ? sendBytes(partAt(hash), 'application/gzip', await zipped(bytes), PART_PATIENCE) : sendBytes(partAt(hash), 'application/octet-stream', bytes, PART_PATIENCE)),
  getPart: (hash) => getBytes(partAt(hash), PART_PATIENCE),
}
export const spaceLeft = (): Promise<CloudSpace> => askServer(cloudSpace, 'GET', '/api/files/space')

/** 别的标签页可能被系统停住了，占着不放。等这么久就不等它 */
const STUCK = 30_000
async function alone(job: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return job()
  const name = nameHere('yuibook.sync')
  let started = false
  try {
    await navigator.locks.request(name, { signal: AbortSignal.timeout(STUCK) }, () => {
      started = true
      return job()
    })
  } catch (e) {
    // 只有等待锁超时才能重试。执行期间的超时可能发生在删除操作之后。
    if (started || !(e instanceof DOMException && e.name === 'TimeoutError')) throw e
    await navigator.locks.request(name, { steal: true }, job)
  }
}

/** 记录和内容由别的文件管，同步要问它们几件事 */
export interface SyncPorts extends Pick<FilesPorts, 'isLive' | 'isUsed' | 'keepsMine'> {
  /** 录音原来叫什么，用来认出格式 */
  nameOf(path: string): string | undefined
  onRows: RowsEar
  onFiles(paths: readonly string[]): void
  /** 每次对完一遍 */
  onDone(): void
}
let db: Database | null = null
let ports: SyncPorts | null = null
let onSignedOut: (() => void) | null = null
let keeper: Keeper | null = null
let end: (() => void) | null = null
let files: FileSync | null = null
let rows: RowSync | null = null
/** 正在读的那一本。连上网以后接着把它拿齐 */
let reading: string | null = null
const ends = new Set<() => void>()
/** 每次和服务器对完一遍，叫一声 */
export function onSynced(listener: () => void): () => void {
  ends.add(listener)
  return () => void ends.delete(listener)
}
const ears = new Set<Ear>()
/** 从别的设备来的修改，放进本机以后告诉画面 */
export function onArrive(listener: Ear): () => void {
  ears.add(listener)
  return () => void ears.delete(listener)
}

/** 云端每本书的情况。一次会变很多个文件，攒一会儿再算 */
const COUNT_WAIT = 150
let counting = false
function count(): void {
  if (counting) return
  counting = true
  setTimeout(() => {
    counting = false
    const books = new Map<string, { size: number; away: Map<string, number> }>()
    for (const { path, file, mine } of files?.all() ?? []) {
      const id = bookOf(path)
      if (!id || !file) continue
      const book = books.get(id) ?? { size: 0, away: new Map() }
      books.set(id, book)
      book.size += file.size
      if (mine === 0 && !path.endsWith('/source')) book.away.set(path, file.size)
    }
    const big = new Map([...(files?.big() ?? [])].flatMap(([id, list]) => (list.size ? [[id, [...list.values()].reduce((a, b) => a + b, 0)] as const] : [])))
    useCloud.setState({ books, big })
  }, COUNT_WAIT)
}

/** 放不下的录音有多大。小的还放得下，不等于它也放得下 */
let refused = 0
async function upload<T>(work: () => Promise<T>, bookId?: string): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (troubleOf(error) === 'full') {
      if (bookId) refused = useCloud.getState().big.get(bookId) ?? 0
      useCloud.setState({ full: true })
    }
    throw error
  }
}
async function fits(): Promise<boolean> {
  if (refused) {
    const { used, limit } = await spaceLeft()
    if (used + refused > limit) return false
  }
  refused = 0
  return true
}

function begin(): void {
  const [base, about, lost, me] = [db, ports, onSignedOut, accountHere()]
  if (!base || !about || !lost || !me || keeper) return
  const table = createSyncTable(nameHere('yuibook-sync'))
  const cloudTable = createCloudTable(nameHere('yuibook-cloud'))
  const content = new Files(CONTENT_DB, { fromServer: true })
  const usage = new Usage(nameHere('yuibook-usage'), { fromServer: true })
  const records = createSync(base, table, remote, nativeLang)
  records.onArrive((writes, already) => {
    for (const f of ears) f(writes, already)
  })
  const others = new BroadcastChannel(nameHere('yuibook.cloud'))
  let device = ''
  const fileSync = createFileSync(
    content,
    cloudTable,
    filesRemote,
    {
      ...about,
      onArrive: about.onFiles,
      onChange(list: readonly Held[]) {
        if (list.length) others.postMessage(list)
        count()
      },
    },
    about.nameOf,
  )
  others.addEventListener('message', ({ data }: MessageEvent<Held[]>) => {
    fileSync.heard(data)
    count()
  })
  files = fileSync
  const text = (path: string) => /^books\/[^/]+\/(text|outline)/.test(path)
  /** 换了页面、退出以后就不用再管 */
  let stopped = false
  const conflicts = liveQuery(() => cloudTable.conflicts.toArray()).subscribe({
    next: (items) => useConflicts.setState({ items }),
    error: watchFailed,
  })
  useConflicts.setState({
    choose: async (item, local) => {
      await alone(async () => {
        if (!rows || stopped) throw new ServerTrouble('offline')
        if (item.kind === 'files') {
          await fileSync.run()
          await fileSync.choose(item.id, item.seq, local, item)
        } else {
          await rows.run()
          await rows.choose(item.id, item.seq, local, item)
        }
      })
      await syncNow()
    },
  })
  let unpublished = new Set<string>()
  const whole = {
    async run(pull = true) {
      device ||= await cloudTable.device()
      rows ??= createRowSync(rowKinds(content, usage, device), cloudTable, rowsRemote, about.onRows, (path) => !!fileSync.find(path)?.file && !unpublished.has(path))
      // 第一次放进这个账号：两边都有的书，先把正文对成一样，句子的编号才对得上
      if (!(await table.progress()).epoch) {
        await fileSync.run()
        await upload(() => fileSync.pushSmall((path) => text(path) && !!fileSync.find(path)?.file))
      }
      await records.run(pull)
      await fileSync.run(pull)
      // 新声音成功提交后才发布说明。旧声音等说明切换完再删除。
      const dirty = await content.unsent.where('table').equals('files').toArray()
      const pending = new Set(
        await content.files
          .where('path')
          .anyOf(dirty.map((u) => u.key))
          .primaryKeys(),
      )
      await upload(() => fileSync.pushSmall((path) => pending.has(path) && !text(path)))
      unpublished = new Set((await content.unsent.where('table').equals('files').toArray()).map((u) => u.key))
      await rows.run(pull)
      about.onDone()
      for (const f of [...ends]) f()
      if (reading) void fill(reading)
      // 同一轮已经拿着标签页之间的同步锁。等小文件交完，失败也走同一条重试路径。
      await upload(() => fileSync.pushSmall())
      if (useCloud.getState().full && (await fits())) useCloud.setState({ full: false })
    },
    async waiting() {
      const counts = await Promise.all([records.waiting(), fileSync.waiting(), content.unsent.where('table').notEqual('files').count(), usage.unsent.count()])
      return Math.max(0, counts.reduce((n, x) => n + x, 0) - (rows?.held() ?? 0))
    },
    conflicts: () => cloudTable.conflicts.count(),
    complete: (syncedAt: number) => table.advance({ syncedAt }),
    held: () => records.held() + (rows?.held() ?? 0),
    isBehind: (now: Rung) => now.records !== records.seen() || now.rows !== rows?.seen() || now.files !== fileSync.seen(),
    onChange(listener: (often: boolean) => void) {
      const offs = [
        base.onChange(({ collection }) => listener(collection === 'progress')),
        ...[content, usage].map((d) => {
          let first = true
          const { unsubscribe } = liveQuery(() => d.unsent.count()).subscribe({
            next(left) {
              if (!first && (left || useSync.getState().waiting)) listener(true)
              first = false
            },
            error: watchFailed,
          })
          return unsubscribe
        }),
      ]
      return () => {
        for (const off of offs) off()
      }
    },
  }
  void background(async () => {
    const { syncedAt } = await table.progress()
    useSync.setState((s) => ({ at: s.at ?? syncedAt }))
  }, readLater)
  // 没有网络时，也看得到哪些书在云端
  void background(fileSync.open, readLater)
  connectCloud({
    need: fileSync.need,
    under: (prefix) => fileSync.under(prefix),
    has: (path) => !!fileSync.find(path)?.file,
    freshen,
    forCleanup: (bookId, job) =>
      alone(async () => {
        const active = rows
        if (!active || stopped) throw new ServerTrouble('offline')
        // watch 在首次同步前只会登记书号。先确认账号、书架和初始游标，再拉取该书。
        await records.run()
        await active.run()
        if (bookId !== null) await active.watch(bookId)
        else await fileSync.run()
        if (active !== rows || stopped) throw new ServerTrouble('signedOut')
        await job()
      }),
    async listen(path, localSize) {
      const server = serverHere()
      await fileSync.ready()
      // 已下载的录音在 audioUrl 直接用本机文件。Web 播放器不能加请求头，不把会话放进网址；
      // Android 原生只有在确认当前空间和服务器存在有效原生凭据时，才放行受信任的录音地址由 Media3 鉴权读取。
      if (server && (await sessionFor(server).catch(() => true))) {
        const nativeReady = await hasNativeSessionFor(server, SPACE).catch(() => false)
        if (!nativeReady) return null
      }
      if (localSize !== undefined && !(await fileSync.canStreamCopy(path, localSize))) return null
      if (stopped || server !== serverHere() || movedElsewhere()) return null
      const found = fileSync.find(path)
      return found?.file ? serverUrl(`/api/files/listen/${me.id}/${found.seq}`) : null
    },
  })
  const mine = keepSynced(whole, {
    set: useSync.setState,
    openBell,
    alone,
    isVisible: () => document.visibilityState === 'visible',
    onSignedOut: () => {
      if (stopped) return
      close()
      lost()
    },
  })
  const close = () => {
    if (stopped) return
    stopped = true
    conflicts.unsubscribe()
    useConflicts.setState({ items: [] })
    mine.stop()
    records.stop()
    others.close()
    connectCloud(null)
    if (keeper === mine) keeper = files = rows = end = null
  }
  keeper = mine
  end = close
}
/** 正要换账号或者服务器：不再听通知，不再重试。没有换成时用 startSync 接着来 */
export const stopSync = (): void => end?.()
/** 本机的数据打开了 */
export function openSync(database: Database, about: SyncPorts): void {
  db = database
  ports = about
  begin()
}
/** 登录着：开始同步。已经在同步就什么都不做 */
export function startSync(signedOut: () => void): void {
  onSignedOut = signedOut
  begin()
}
export const syncNow = (): Promise<void> => keeper?.now() ?? Promise.resolve()

/** 这几个手上没有的，拿来 */
export const bringFiles = (paths: readonly string[]): Promise<void> => files?.need(paths) ?? Promise.resolve()
/** 看看别的设备是不是已经做好了。连不上就按手上有的来 */
export async function freshen(bookId: string): Promise<void> {
  if (rows) await background(rows.watch(bookId), syncLater)
}
/** 正在读这一本：解释和朗读的说明先拿来，正文、插图在后面慢慢拿齐 */
export function follow(bookId: string): void {
  reading = bookId
  void freshen(bookId)
  void fill(bookId)
}
async function fill(bookId: string): Promise<void> {
  const mine = files
  const left = mine
    ?.under(`books/${bookId}/`)
    .filter(isForReading)
    .sort((a, b) => orderOf(a) - orderOf(b) || (a < b ? -1 : 1))
  if (mine && left?.length) await background(mine.need(left), syncLater)
}

const mustSync = (): FileSync => {
  if (!files) throw new ServerTrouble('signedOut')
  return files
}
export function uploadBook(bookId: string): Transfer {
  const { step, close } = mustSync().upload(bookId)
  return { close, step: () => upload(step, bookId) }
}
export const downloadBook = (bookId: string): Transfer => mustSync().download(bookId)
export const nextNativeDownload = (bookId: string) => files?.nextBigDownload(bookId) ?? null
export const nextNativeUpload = (bookId: string) => files?.nextBigUpload(bookId) ?? Promise.resolve(null)
export const commitNativeDownload = (path: string, opts: { expectedSeq: number; expectedEpoch?: string; expectedParts?: readonly string[]; blob: Blob }): Promise<boolean> => files?.commitNativeDownload(path, opts) ?? Promise.resolve(false)
export const commitNativeUpload = (path: string, opts: { seq: number; from: number; epoch: string; expectedUnsentId?: string; expectedUnsentMark?: number; expectedParts?: readonly string[]; expectedType?: string }): Promise<boolean> => files?.commitNativeUpload(path, opts) ?? Promise.resolve(false)
export const commitNativeUploadConflict = (path: string, otherJson: string): Promise<boolean> => files?.commitNativeUploadConflict(path, otherJson) ?? Promise.resolve(false)
/** 从云端和本机彻底删掉一本书的文件 */
export async function forgetBook(bookId: string, removeRows: () => Promise<void>): Promise<void> {
  await alone(async () => {
    const current = mustSync()
    const made = rows
    if (!made || ports?.isLive(bookId)) throw new ServerTrouble('broken')
    const epoch = current.epoch()
    const pending = useConflicts.getState().items.some((c) => bookOf(c.key) === bookId || c.key.startsWith(`${bookId}/`) || c.key.startsWith(`s/${bookId}/`))
    if (!epoch || pending) throw new ServerTrouble('broken')
    await askServer(null, 'POST', '/api/files/erase-book', { epoch, book: bookId, files: current.seen(), rows: made.seen() }, slowly)
    await made.watch(bookId)
    await removeRows()
    await made.run()
    if (await made.hasBook(bookId)) throw new ServerTrouble('broken')
    await current.forget(bookId)
  })
  void syncNow()
}
/** 传文件时出的错，换成任务认得的说法 */
export const transferCode = (e: unknown): string => {
  const trouble: Trouble = troubleOf(e)
  if (!(e instanceof ServerTrouble)) return ''
  return trouble === 'offline' || trouble === 'moved' ? 'offline' : trouble === 'full' ? 'cloud.full' : trouble === 'signedOut' || trouble === 'otherAccount' ? 'cloud.signedOut' : trouble === 'notFound' ? 'cloud.gone' : 'cloud.broken'
}

if (typeof document !== 'undefined') {
  addEventListener('online', () => void syncNow())
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? void syncNow() : keeper?.leave()))
}
