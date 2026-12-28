import { type Book, type Chapter, cloud, getData, loadAround, type SoundTable } from '../../data/index.ts'
import { hasNativeAiQueue, hasNativeAudioTranscoder, stayAwake } from '../../platform/index.ts'
import { costOf, type Price } from '../models.ts'
import { bookTitleOf, buildNativeSpeechRequestItem, currentSpeechModelId, handoffNativeAiBatch, type SerializableSpeechItem, settleNativeAi, speechResponseFormatOf, speechStyleOf } from '../native/index.ts'
import { type Preview, type Progress, queue, type Runner } from '../queue/index.ts'
import { codeOf, retrySchedule } from '../send.ts'
import { isSilent, sentencePrefix, sentenceWanted, speechFolder, type Wanted } from './key.ts'
import { isOwnFault, type Sounds } from './sounds.ts'

/** 同时发几句 */
const AT_ONCE = 4

export interface Aim {
  bookId: string
  chapterId: string
  voice: string
  /** 比这个时间旧的重新念。0 是有的都不动 */
  since: number
}
const START = 'speech/'
/** 编号里写着要做什么，所以同一件事不会排两次，关掉以后也知道从哪里接着做 */
export const speechJob = ({ bookId, chapterId, voice, since }: Aim): string => START + [bookId, chapterId, voice, since].map((x) => encodeURIComponent(x)).join('/')
export function readSpeechJob(id: string): Aim | null {
  const [bookId, chapterId, voice, since] = id.startsWith(START) ? id.slice(START.length).split('/').map(decodeURIComponent) : []
  return bookId && chapterId && voice ? { bookId, chapterId, voice, since: Number(since) } : null
}

/** 一章里要念的每一句，和没有字、不用念的 */
async function linesOf(bookId: string, chapterId: string, voice: string): Promise<{ lines: { wanted: Wanted; seconds: number }[]; quiet: Wanted[] } | null> {
  const chapter = getData()
    .library.book(bookId)
    ?.chapters.find((c) => c.id === chapterId)
  if (!chapter?.done) return null
  // 别的设备念过的，不再花钱
  await cloud.freshen(bookId)
  await loadAround(bookId, chapter.index)
  // 读进来以后书是新的一份
  const book = getData().library.book(bookId)
  const all = (book?.sentences.slice(chapter.from, chapter.from + chapter.count) ?? []).flatMap((s) => (s && book ? [{ wanted: sentenceWanted(book, s, voice), seconds: book.lang.seconds(s.text) }] : []))
  return { lines: all.filter((l) => !isSilent(l.wanted.text)), quiet: all.map((l) => l.wanted).filter((w) => isSilent(w.text)) }
}

export interface SpeechPlan {
  /** 还差几句，一共几句 */
  left: number
  total: number
  /** 差的念出来大约多长 */
  seconds: number
  /** 大约多少美元。不知道价格是 null */
  dollars: number | null
}
/** 开始以前先说清楚。念过的不算 */
export async function planSpeech({ bookId, chapterId, voice, since }: Aim, table: Pick<SoundTable, 'under'>, model: { id: string; price: Price | null }): Promise<SpeechPlan | null> {
  const found = await linesOf(bookId, chapterId, voice)
  if (!found) return null
  const have = new Map((await table.under(sentencePrefix(bookId, voice))).map((r) => [r.key, r]))
  const left = found.lines.filter(({ wanted: { key, text } }) => {
    const row = have.get(key)
    return !row || row.text !== text || row.madeAt < since
  })
  const seconds = left.reduce((n, l) => n + l.seconds, 0)
  const price = costOf('speech', model.id, model.price)
  return { left: left.length, total: found.lines.length, seconds, dollars: price && (price.dollars * seconds) / 3600 }
}

export interface ChapterTools {
  sounds: Pick<Sounds, 'store' | 'has' | 'forget'>
  table: Pick<SoundTable, 'join' | 'markQuiet'>
  stayAwake(): () => void
}
/** 从还没有的那几句接着做 */
export async function openChapter(id: string, { sounds, table, stayAwake }: ChapterTools, running: () => boolean = () => true, manualResume?: boolean): Promise<Runner | null> {
  const aim = readSpeechJob(id)
  const found = aim && (await linesOf(aim.bookId, aim.chapterId, aim.voice))
  if (!aim || !found?.lines.length) return null
  const { bookId, chapterId, voice, since } = aim
  const all = found.lines.map((l) => l.wanted)
  const have = await Promise.all(all.map((w) => sounds.has(w, since)))
  const todo = all.filter((_, i) => !have[i])
  let done = all.length - todo.length

  // 有后台队列的平台（Android、桌面版），将待生成的句子交给它整批生成，失败上抛不假完成
  if (hasNativeAiQueue() && todo.length > 0) {
    let phase: 'idle' | 'done' = 'idle'
    const sleep = stayAwake()
    return {
      async close() {
        sleep()
      },
      async step(preview) {
        if (phase === 'done' || !running()) return null
        const model = currentSpeechModelId()
        const responseFormat = speechResponseFormatOf(model)
        const nativeItems = todo.map((w, i) => buildNativeSpeechRequestItem(`s_${i}`, { model, voice, text: w.text, lang: w.lang }))
        const speechItems: SerializableSpeechItem[] = todo.map((w, i) => ({
          itemId: `s_${i}`,
          key: w.key,
          lang: w.lang,
          sentenceId: w.key.split('/').at(-1) ?? `s_${i}`,
          text: w.text,
          voice,
          style: speechStyleOf(w.lang),
          model,
          seconds: found.lines.find((l) => l.wanted.key === w.key)?.seconds ?? 1,
          responseFormat,
        }))
        const outcome = await handoffNativeAiBatch({
          businessJobId: id,
          kind: 'speech',
          bookId,
          chapterId,
          title: bookTitleOf(bookId),
          voice,
          model,
          concurrency: AT_ONCE,
          items: nativeItems,
          speechItems,
          running,
          manualResume,
          progressBase: done,
          progress: (activity, received) => preview?.({ done: done + received, total: all.length, activity }),
        })
        // 没有原生转码的平台和网页一样：对方拒绝的那几句空着，别的照常接成一章
        const joins = !hasNativeAudioTranscoder()
        const enough = joins && outcome.status === 'failed' && outcome.settled && (await Promise.all(all.map((w) => sounds.has(w, since)))).some(Boolean)
        if ((outcome.status === 'failed' && !enough) || outcome.status === 'lost') throw new Error('speech.bad')
        if (outcome.status === 'paused_user' || outcome.status === 'cancelled') return null
        await table.markQuiet(found.quiet)
        if (joins) {
          preview?.({ activity: { stage: 'join' } })
          await table.join(
            all.map((w) => w.key),
            `${speechFolder(bookId, voice)}/${chapterId}-${Date.now().toString(36)}.mp3`,
          )
        }
        sounds.forget(sentencePrefix(bookId, voice))
        phase = 'done'
        return null
      },
    }
  }
  /** 准备时记下未能生成的句子，实际播放时按缺少音频处理 */
  let refused = ''
  let made = done
  let report: Preview | undefined
  let retryAt: number | undefined
  const onRetry = retrySchedule((time) => {
    retryAt = time
    report?.({ activity: { stage: 'speech', retryAt } })
  })
  const going = new Map<Wanted, Promise<{ w: Wanted; cost?: number; error?: unknown }>>()
  const sleep = stayAwake()
  const progress = (cost = 0): Progress => ({ done, total: all.length, cost })
  return {
    async close() {
      const rest = await Promise.all(going.values())
      sleep()
      if (!rest.length) return
      done += rest.filter((r) => r.cost !== undefined).length
      return progress(rest.reduce((sum, r) => sum + (r.cost ?? 0), 0))
    },
    async step(preview) {
      if (getData().library.book(bookId)?.record.removedAt !== null) return null
      report = preview
      preview?.({ done, total: all.length, activity: { stage: 'speech', retryAt } })
      while (going.size < AT_ONCE) {
        const w = todo.shift()
        if (!w) break
        going.set(
          w,
          sounds.store(w, since, onRetry).then(
            (cost) => ({ w, cost }),
            (error) => ({ w, error }),
          ),
        )
      }
      if (going.size) {
        const { w, cost, error } = await Promise.race(going.values())
        going.delete(w)
        if (cost === undefined) {
          const code = codeOf(error)
          if (!isOwnFault(code)) {
            todo.unshift(w)
            throw error
          }
          refused = code
        } else made++
        done++
        return progress(cost)
      }
      if (!made) throw new Error(refused)
      await table.markQuiet(found.quiet)
      preview?.({ activity: { stage: 'join' } })
      // 都有了，接成一个文件。锁屏时才能一直放下去
      await table.join(
        all.map((w) => w.key),
        `${speechFolder(bookId, voice)}/${chapterId}-${Date.now().toString(36)}.mp3`,
      )
      sounds.forget(sentencePrefix(bookId, voice))
      return null
    },
  }
}

/** 登记“生成一章”怎么做。要在 queue.start() 以前 */
export function registerSpeech(tools: Omit<ChapterTools, 'stayAwake'> & Partial<ChapterTools>): void {
  queue.register('speech', {
    lane: 'paid',
    hopeless: isOwnFault,
    open: async (job, running, manual, preview) => {
      await settleNativeAi(job, running, manual, preview)
      if (!running()) return null
      return openChapter(job.id, { stayAwake, ...tools }, running, manual)
    },
  })
}
export const startSpeech = (aim: Aim, plan: Pick<SpeechPlan, 'left' | 'total'>): Promise<void> => queue.add({ id: speechJob(aim), kind: 'speech', bookId: aim.bookId, done: plan.total - plan.left, total: plan.total })

/** 这一章存好了几句 */
export const spokenIn = (book: Book, chapter: Chapter, have: ReadonlySet<string>): number => book.ids.slice(chapter.from, chapter.from + chapter.count).filter((id) => have.has(id)).length
