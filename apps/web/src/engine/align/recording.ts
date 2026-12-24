import { type AudioTrack, chapterOf, type OutlineChapter, sentenceId, type TimingPack, timingPack } from '@yuibook/shared'
import { type Book, cloud, contentStore, dataStore, getData, nameHere, run, setAudio, type Undo } from '../../data/index.ts'
import { outlineOf } from '../../data/library.ts'
import { markOf } from './ids.ts'
import { writeLrc } from './lrc.ts'
import type { Matched } from './match.ts'

export interface NewRecording {
  book: Book
  /** 新选的录音。null 是沿用现在的，只换歌词 */
  sound: { file: Blob & { name: string }; duration: number } | null
  /** 对好的歌词。没有的话，按句子长短估计每句的时间 */
  lyrics: { file: Blob; found: Matched } | null
}

const cents = (n: number) => Math.round(n * 100) / 100

/** 原文只读一次。未加载的章按句子编号取原文，用户改过、拆分和合并的句子已经在书里。 */
export async function lyricsFor(book: Book): Promise<string> {
  const packs = await contentStore.loadText(book.record, book.record.chapters)
  const original = new Map(packs.flatMap((p) => p.sentences.map((s) => [s.id, s.text] as const)))
  const sentences = book.ids.map((id, i) => book.sentences[i] ?? { id, until: id, text: original.get(id) ?? '' })
  return writeLrc({ ...book, sentences }, await markOf(packs))
}
/** 按句子长短估计每句从哪里开始。已经对好的章不动，其余的分剩下的时间 */
export function estimated(chapters: readonly OutlineChapter[], duration: number, known: ReadonlyMap<string, TimingPack> = new Map()): TimingPack[] {
  const out: TimingPack[] = []
  /** 对好的一章从哪里到哪里。录音里没有读的章不占时间 */
  const spanOf = (c: OutlineChapter): [number, number] | null => {
    const pack = known.get(c.id)
    const starts = Object.values(pack?.starts ?? {})
    const last = starts.reduce((a, b) => Math.max(a, b), -1)
    if (!pack || last < 0) return null
    const id = Object.keys(pack.starts).find((k) => pack.starts[k] === last) ?? ''
    return [starts.reduce((a, b) => Math.min(a, b), last), pack.ends[id] ?? Math.min(duration, last + (c.seconds[Number(id.split('-')[1]) - 1] ?? 0))]
  }
  let at = 0
  for (let i = 0; i < chapters.length; ) {
    const c = chapters[i] as OutlineChapter
    const done = known.get(c.id)
    if (done) {
      out.push(done)
      at = Math.max(at, spanOf(c)?.[1] ?? at)
      i++
      continue
    }
    const group: OutlineChapter[] = []
    while (i < chapters.length && !known.has((chapters[i] as OutlineChapter).id)) group.push(chapters[i++] as OutlineChapter)
    const next = chapters.slice(i).reduce<number | null>((found, x) => found ?? spanOf(x)?.[0] ?? null, null)
    const room = Math.max(0, (next ?? duration) - at)
    const total = group.flatMap((x) => x.seconds).reduce((sum, n) => sum + n, 0) || 1
    let before = 0
    for (const x of group) {
      const starts: Record<string, number> = {}
      x.seconds.forEach((n, k) => {
        starts[sentenceId(x.id, k + 1)] = cents(at + (before / total) * room)
        before += n
      })
      out.push(timingPack.parse({ version: 1, chapter: x.id, duration, starts, by: 'estimate' }))
    }
  }
  return out
}
function fromLyrics(chapters: readonly OutlineChapter[], duration: number, { starts, ends }: Matched): TimingPack[] {
  const of = (all: Record<string, number>, chapter: string) => Object.fromEntries(Object.entries(all).flatMap(([id, at]) => (chapterOf(id) === chapter ? [[id, cents(at)]] : [])))
  return chapters.map((c) => timingPack.parse({ version: 1, chapter: c.id, duration, starts: of(starts, c.id), ends: of(ends, c.id), by: 'lyrics' }))
}

/** 存录音和清理旧录音不能同时做，别的标签页也算 */
const alone = <T>(job: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request(nameHere('yuibook.sound'), job) as Promise<T>) : job())

// 同一页的撤销历史和待重试的记录会一直保留到关闭。其他页面不能提前清理录音。
const keep = nameHere('yuibook.sound.keep')
let guarded = false
async function keepUntilClose() {
  if (!navigator.locks || guarded) return
  const started = Promise.withResolvers<void>()
  void navigator.locks
    .request(keep, { mode: 'shared' }, () => {
      guarded = true
      started.resolve()
      return new Promise<void>((resolve) => {
        addEventListener(
          'pagehide',
          () => {
            guarded = false
            resolve()
          },
          { once: true },
        )
      })
    })
    .catch(started.reject)
  await started.promise
}

const cleanWhenSafe = (work: () => Promise<void>) =>
  alone(async () => {
    try {
      await dataStore.confirmed()
    } catch (error) {
      // 待重试的记录由统一弹窗处理，不能用内存中的新版本清掉旧录音。
      if (error instanceof Error && error.message === 'storage.unsaved') return
      throw error
    }
    if (!navigator.locks) return work()
    await navigator.locks.request(keep, { ifAvailable: true }, async (lock) => {
      if (lock) await work()
    })
  })

async function saveAudio(bookId: string, audio: AudioTrack | null): Promise<Undo> {
  await keepUntilClose()
  const undo = run(setAudio({ bookId, audio }))
  await dataStore.confirmed()
  return undo
}
export const detachRecording = (bookId: string) => alone(() => saveAudio(bookId, null))

/** 配上录音，歌词可有可无。录音原样保存，不处理。返回撤销它的函数 */
export const attachRecording = ({ book, sound, lyrics }: NewRecording): Promise<Undo> =>
  alone(async () => {
    const content = getData().content.get(book.id)
    // 录音在别的设备上、这里没有的，不能沿用
    const old = book.recording && book.record.audio
    if (!content) throw new Error('content.missing')
    // 每次配录音或歌词都单独存时间。文件名、大小和时长都相同，也可能是不同的录音。
    const id = `user-${crypto.randomUUID()}`
    let audio: Omit<AudioTrack, 'id' | 'timing'>
    if (sound) {
      const { file, duration } = sound
      audio = { name: file.name, file: `audio/${id}`, duration }
    } else if (old) audio = { name: old.name, file: old.file, duration: old.duration }
    else throw new Error('audio.missing')
    const chapters = outlineOf(content, book.lang)
    const packs = lyrics ? fromLyrics(chapters, audio.duration, lyrics.found) : estimated(chapters, audio.duration)
    if (sound) await contentStore.putFile(`books/${book.id}/${audio.file}`, sound.file)
    if (lyrics) await contentStore.putFile(`books/${book.id}/lyrics/${id}.lrc`, lyrics.file)
    await contentStore.putAll(Object.fromEntries(packs.map((p) => [`books/${book.id}/timing/${id}/${p.chapter}.json`, p])))
    // 存的这一会儿里，书的内容可能变了，重新取一次
    const now = getData().content.get(book.id) ?? content
    dataStore.setContent([[book.id, { ...now, timing: { ...now.timing, [id]: packs } }]])
    return saveAudio(book.id, { ...audio, id, timing: lyrics ? 'lyrics' : 'estimate' })
  })

/** 不是现在这个录音的：换掉、移除了的 */
function unusedIn(paths: readonly string[], has: (path: string) => boolean): string[] {
  const { books } = getData().records
  return paths.filter((path) => {
    const [, bookId = '', folder = '', name = ''] = path.split('/')
    const book = books.get(bookId)
    // 录音换成了别的设备上的那一份，还没有传上来：原来的先留着，不然一份都没有了
    if (!book || (book.audio && !has(`books/${bookId}/${book.audio.file}`))) return false
    // 识别好的、问过的，跟着录音文件走：换一份歌词，再对齐时还能用
    if (['heard', 'asked'].includes(folder)) return book.audio?.file !== `audio/${name}`
    if (!['audio', 'timing', 'lyrics'].includes(folder)) return false
    return folder === 'audio' ? book.audio?.file !== `audio/${name}` : book.audio?.id !== name.replace(/\.lrc$/, '')
  })
}
/** 换掉、移除了的录音占好几百 MB。关掉应用以后已经不能撤销了，下次打开时删掉 */
export const cleanRecordings = (): Promise<void> =>
  cleanWhenSafe(async () => {
    const paths = await contentStore.list('books/')
    const here = new Set(paths)
    const unused = unusedIn(paths, (path) => here.has(path) || cloud.has(path))
    if (unused.length) await contentStore.remove(unused)
  })
/** 换掉这么久了，在换的那台设备上也早就不能撤销了 */
const SETTLED = 24 * 3600_000
/** 云端也不留换掉了的录音。要在和服务器对过一遍以后：记录旧的话，会把别的设备新配的当成没用的 */
export const cleanCloud = (now = Date.now()): Promise<void> =>
  cleanWhenSafe(async () => {
    const { books } = getData().records
    const old = (path: string) => (books.get(path.split('/')[1] ?? '')?.updatedAt ?? now) < now - SETTLED
    const unused = unusedIn(cloud.under('books/').filter(old), cloud.has)
    if (unused.length) await contentStore.remove(unused)
  })
