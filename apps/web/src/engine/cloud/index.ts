import { type Book, clearPieces, getData } from '../../data/index.ts'
import { type BookInCloud, downloadBook, nextNativeDownload, nextNativeUpload, onSynced, type Transfer, transferCode, uploadBook, useCloud, useSync } from '../../data/sync/index.ts'
import { background } from '../../errors.ts'
import { hasNativeTransfer, stayAwake } from '../../platform/index.ts'
import { cleanCloud, cleanRecordings } from '../align/recording.ts'
import { handoffNativeTransfer, waitNativeTransfer } from '../android/index.ts'
import { queue, type Runner } from '../queue/index.ts'

export const uploadJob = (bookId: string): string => `upload/${bookId}`
export const downloadJob = (bookId: string): string => `download/${bookId}`

/** 朗读小的不提，读的时候自己会拿。这么大才说在云端 */
const WORTH = 4 * 1024 * 1024
export interface Away {
  kind: 'audio' | 'speech'
  /** 还没有下载的有多大 */
  bytes: number
}
/** 这本书有什么还在云端、没有下载的：现在用的录音，或者很多朗读。都在就是 null */
export function awayOf(book: Pick<Book, 'id' | 'record'>, cloud: BookInCloud | undefined): Away | null {
  if (!cloud?.away.size) return null
  let [bytes, spoken] = [0, 0]
  const audio = book.record.audio && `books/${book.id}/${book.record.audio.file}`
  for (const [path, size] of cloud.away) {
    bytes += size
    if (path.startsWith(`books/${book.id}/speech/`)) spoken += size
  }
  if (audio && cloud.away.has(audio)) return { kind: 'audio', bytes }
  return spoken > WORTH ? { kind: 'speech', bytes } : null
}

/** 传文件时的错换成任务认得的代码；Android 原生可用时大文件交给原生 UIDT/WorkManager 队列 */
function runnerOf(direction: 'download' | 'upload', bookId: string, transfer: Transfer, running: () => boolean): Runner {
  const sleep = stayAwake()
  const businessJobId = direction === 'download' ? downloadJob(bookId) : uploadJob(bookId)
  return {
    async step() {
      try {
        if (hasNativeTransfer()) {
          const title = getData().library.book(bookId)?.record.title || 'YuiBook'
          if (direction === 'download') {
            const spec = nextNativeDownload(bookId)
            if (spec) {
              const handed = await handoffNativeTransfer({
                direction: 'download',
                businessJobId,
                bookId,
                title,
                remotePath: spec.path,
                mimeType: spec.type,
                totalBytes: spec.size,
                parts: spec.parts,
                epoch: spec.epoch,
                seq: spec.seq,
              })
              if (handed.state === 'failed') throw new Error('cloud.broken')
              if (handed.state === 'paused') return null
              if (handed.state === 'waiting' && handed.nativeJobId) {
                const done = await waitNativeTransfer(handed.nativeJobId, running)
                if (done.status === 'paused') return null
                if (done.status === 'lost') throw new Error('cloud.broken')
                if (done.status === 'cancelled') return null
                if (done.status === 'failed') throw new Error(done.errorCode === 'signedOut' ? 'cloud.signedOut' : 'cloud.broken')
              }
              return { done: spec.size, total: Math.max(1, spec.size) }
            }
          } else {
            const spec = await nextNativeUpload(bookId)
            if (spec) {
              const handed = await handoffNativeTransfer({
                direction: 'upload',
                businessJobId,
                bookId,
                title,
                remotePath: spec.path,
                mimeType: spec.type,
                totalBytes: spec.size,
                parts: spec.parts,
                epoch: spec.epoch,
                seq: spec.seq,
                unsentId: spec.unsentId,
                unsentMark: spec.unsentMark,
                blob: spec.blob,
              })
              if (handed.state === 'failed') throw new Error('cloud.broken')
              if (handed.state === 'paused') return null
              if (handed.state === 'waiting' && handed.nativeJobId) {
                const done = await waitNativeTransfer(handed.nativeJobId, running)
                if (done.status === 'paused') return null
                if (done.status === 'lost') throw new Error('cloud.broken')
                if (done.status === 'cancelled') return null
                if (done.status === 'failed' && done.errorCode !== 'other') {
                  throw new Error(done.errorCode === 'full' ? 'cloud.full' : done.errorCode === 'signedOut' ? 'cloud.signedOut' : 'cloud.broken')
                }
              }
              return { done: spec.size, total: Math.max(1, spec.size) }
            }
          }
        }
        return await transfer.step()
      } catch (e) {
        const code = transferCode(e)
        throw code ? new Error(code) : e
      }
    },
    close() {
      transfer.close()
      sleep()
    },
  }
}
/** 没有登录时没有东西可以传，等登录了再说 */
const opened = async (direction: 'download' | 'upload', bookId: string, open: () => Transfer, running: () => boolean): Promise<Runner> => {
  try {
    return runnerOf(direction, bookId, open(), running)
  } catch (e) {
    throw new Error(transferCode(e) || 'unknown')
  }
}
export function startDownload(bookId: string): void {
  const size = [...(useCloud.getState().books.get(bookId)?.away.values() ?? [])].reduce((a, b) => a + b, 0)
  void queue.add({ id: downloadJob(bookId), kind: 'download', bookId, done: 0, total: Math.max(1, size) }, 'first')
}
/** 大的录音排队传。自己暂停了的不动 */
function enqueue(big: ReadonlyMap<string, number>): void {
  const jobs = queue.jobs.getState()
  for (const [bookId, size] of big) if (!jobs[uploadJob(bookId)]) void queue.add({ id: uploadJob(bookId), kind: 'upload', bookId, done: 0, total: size })
}

/** 登记“上传”“下载”怎么做。要在 queue.start() 以前 */
export function registerCloud(): void {
  const hopeless = (code: string) => code === 'cloud.gone'
  queue.register('upload', { lane: 'net', hopeless, open: ({ bookId }, running) => opened('upload', bookId, () => uploadBook(bookId), running) })
  queue.register('download', { lane: 'net', hopeless, open: ({ bookId }, running) => opened('download', bookId, () => downloadBook(bookId), running) })
}
/** 要在 queue.start() 以后 */
export function startCloudWork(): void {
  enqueue(useCloud.getState().big)
  useCloud.subscribe(({ big, full }, old) => {
    if (big !== old.big) enqueue(big)
    if (old.full && !full) queue.recovered('cloud.full')
  })
  useSync.subscribe(({ at, waiting, trouble, working }, old) => {
    // 大文件仍在排队时不用等全部传完，网络和账号恢复就要继续。
    if (trouble || working || (at === old.at && waiting === old.waiting && !old.working && !old.trouble)) return
    queue.recovered('cloud.signedOut')
    queue.recovered('offline')
  })
  // 取消了的下载，拿到一半的不再留着
  const cleanup = { area: 'sync', code: 'storage.cleanup', level: 'warning', recovering: true } as const
  void background(() => clearPieces((bookId) => queue.jobs.getState()[downloadJob(bookId)] !== undefined), cleanup)
  // 记录是新的了，才知道云端哪些录音没有用了
  const off = onSynced(() => {
    off()
    void background(async () => {
      await cleanRecordings()
      await cleanCloud()
    }, cleanup)
  })
}
