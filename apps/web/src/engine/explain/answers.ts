import { language, wrongTarget } from '@yuibook/languages'
import type { LookupResult } from '@yuibook/shared'
import { preserveStudy, wordClass } from '@yuibook/shared'
import { createStore } from 'zustand/vanilla'
import { type AnswerRow, askKey, type CardName, cardIn, cardKey, cardPrefix, type ExplainTable, imageKey, nameHere, type Talk, talkKey } from '../../data/index.ts'
import { readPaid, saveLocally } from '../save.ts'
import { codeOf } from '../send.ts'
import type { Answer, Ask } from './ask.ts'
import { calm } from './calm.ts'
import { type CardAsk, cardPrompt, isUsable, type Known, picturePrompt, readEntry, type TextAsk, talkPrompt, textPrompt } from './entry.ts'
import type { Prompt } from './prompt.ts'

/** 正在问的一条，或者刚才没有做成的 */
export interface Answering {
  since: number
  /** 为什么没有做成 */
  code?: string
  /** 做好了。存着的马上就能看到，这里再留一会儿，画面不会空一下 */
  done?: true
  /** 本来就有，正在重新问 */
  redo?: true
  /** 已经写出来的 */
  part?: LookupResult
  text?: string
}
export interface AnswerTools {
  table: Pick<ExplainTable, 'answer' | 'answers' | 'putAnswers' | 'changeAnswer'>
  ask: Ask
  keep(): void
  /** 存图片。返回以后怎么找到它 */
  putPicture(image: string): Promise<string>
  now?(): number
}
type Undo = () => Promise<void>
export interface Got {
  result: LookupResult
  /** 换回原来的那一份 */
  undo: Undo
}
export interface About {
  native: string
  bookId: string | null
  /** 从书里来的：前后几句 */
  around: readonly string[]
}

/** 写错了的，自动再问一次 */
const TRIES = 2
/** 回答大约多少 token */
const ABOUT = { card: 700, picture: 2_500, talk: 400 }
const LINGER = 2_000
const nothing: Undo = async () => undefined

/** 词条、查询、接着问：都是先查存着的，没有才请求。别处只能从这里要 */
export function createAnswerer({ table, ask, keep, putPicture, now = Date.now }: AnswerTools) {
  const answering = createStore<Record<string, Answering>>(() => ({}))
  const drop = (key: string) => answering.setState(({ [key]: _, ...rest }) => rest, true)
  const set = (key: string, next: Answering) => answering.setState({ [key]: next })
  const underway = new Map<string, Promise<unknown>>()
  const alone = <T>(key: string, work: () => Promise<T>): Promise<T> => (globalThis.navigator?.locks ? (navigator.locks.request(nameHere(`yuibook.explain.${key}`), work) as Promise<T>) : work())

  /** 同一条同时只问一次。离开了也照样做完存好 */
  function once<T>(key: string, redo: boolean, work: (show: (now: Pick<Answering, 'part' | 'text'>) => void) => Promise<T>): Promise<T> {
    const old = underway.get(key)
    if (old) return old as Promise<T>
    const base: Answering = { since: now(), ...(redo ? { redo } : {}) }
    set(key, base)
    const shown = calm<Pick<Answering, 'part' | 'text'>>((part) => set(key, { ...base, ...part }))
    const job = alone(key, () => work(shown.add))
      .then(
        (v) => {
          shown.stop()
          set(key, { ...answering.getState()[key], ...base, done: true })
          const mine = answering.getState()[key]
          setTimeout(() => answering.getState()[key] === mine && drop(key), LINGER)
          return v
        },
        (error) => {
          shown.stop()
          set(key, { ...base, code: codeOf(error) })
          throw error
        },
      )
      .finally(() => underway.delete(key))
    underway.set(key, job)
    return job
  }
  /** 问一条格式固定的。写错了再问一次 */
  async function request(prompt: Prompt, known: Known, about: number, bookId: string | null, onPart: (part: LookupResult) => void, images: readonly string[] = []): Promise<{ result: LookupResult; answer: Answer }> {
    for (let n = 0; n < TRIES; n++) {
      const answer = await ask(prompt, { pace: 'now', bookId, about, images }, (text) => {
        const it = readEntry(text, known)
        if (it?.result.meaning) onPart(it.result)
      })
      const it = readEntry(answer.text, known)
      if (answer.finish === 'content') throw new Error('content')
      if (answer.finish === 'cut') throw new Error(globalThis.navigator?.onLine === false ? 'offline' : 'openrouter.busy')
      if (it?.whole && known.kind === 'image' && !it.result.query) throw new Error('explain.empty')
      if (it?.whole && isUsable(it.result, known.native)) return { result: it.result, answer }
    }
    throw new Error('explain.bad')
  }
  const rowOf = (key: string, result: LookupResult | null, { model, cost }: Pick<Answer, 'model' | 'cost'>, talks: Talk[] = []): AnswerRow => ({ key, result, talks, model, cost, madeAt: now() })
  /** 本机存不下时，重看和重试都用这份，不能覆盖后来重新问的。 */
  const pending = new Map<string, AnswerRow>()
  const questions = new Map<string, string>()
  const find = (key: string) => pending.get(key) ?? readPaid(() => table.answer(key))
  const findCard = async (name: CardName) => {
    const prefix = cardPrefix(name)
    const local = cardIn(
      Array.from(pending.values()).filter((r) => r.key.startsWith(prefix)),
      name,
    )
    return local ?? cardIn(await readPaid(() => table.answers(prefix)), name)
  }
  const save = async (result: AnswerRow, { image, card }: { image?: string; card?: { name: CardName; fresh: boolean } } = {}): Promise<Undo> => {
    keep()
    let back = nothing
    const alias = card && { ...result, key: cardKey(card.name), cost: 0 }
    const rows = alias ? [result, alias] : [result]
    for (const row of rows) pending.set(row.key, row)
    const clear = () => {
      for (const row of rows) if (pending.get(row.key) === row) pending.delete(row.key)
    }
    await saveLocally('lookup', async (retry) => {
      const current: AnswerRow[] = []
      for (const row of rows) {
        if (pending.get(row.key) !== row) continue
        // 已经付过费。连同词条索引一起补存，不能把索引读失败当成没有词条。
        if (card && row === alias) {
          const old = cardIn(await table.answers(cardPrefix(card.name)), card.name)
          if (old && (!card.fresh || (retry && old.madeAt > row.madeAt))) continue
          current.push(old ? { ...row, key: old.key, result: row.result ? preserveStudy(row.result, old.result) : null } : row)
          continue
        }
        if (retry && ((await table.answer(row.key))?.madeAt ?? 0) > row.madeAt) continue
        if (image && row.result?.image === image) row.result = { ...row.result, image: await putPicture(image) }
        current.push(row)
      }
      if (current.length) back = await table.putAnswers(current)
      clear()
    })
    return async () => {
      clear()
      await back()
    }
  }
  /** 和 cardOf 一样：音标不放进钥匙，里面的斜线会把钥匙拆错 */
  const readingFor = (kind: string, r: Pick<LookupResult, 'reading' | 'query' | 'lang'>) => (kind === 'grammar' || r.reading === r.query || !language(r.lang).readingAbove ? '' : r.reading)

  return {
    answering,
    /** 一个词条 */
    card(want: CardAsk, { bookId, fresh = false }: { bookId: string | null; fresh?: boolean }): Promise<Got> {
      const key = cardKey(want)
      return once(key, fresh, async (show) => {
        const have = await findCard(want)
        // 排到本次请求时，别的标签页可能已经把旧词条补充好了。
        if (have?.result && !fresh && (!want.study || have.result.collocations !== undefined)) return { result: have.result, undo: nothing }
        const known: Known = { kind: want.kind, query: want.text, lang: want.lang, native: want.native, reading: want.reading || (want.said ?? ''), pos: want.pos, type: want.type }
        const { result, answer } = await request(cardPrompt(want), known, ABOUT.card, bookId, (part) => show({ part }))
        if (want.study) {
          // 空数组表示已查过但没有合适搭配。补齐旧词条时保留原有例句和近义词。
          result.collocations ??= []
          const previous = have?.result
          if (previous) {
            result.senses = [...previous.senses, ...result.senses.filter((s) => !previous.senses.some((p) => p.text === s.text))]
            result.related.push(...previous.related.filter((p) => !result.related.some((s) => s.text === p.text)))
            result.note = result.note || previous.note
          }
        }
        Object.assign(result, preserveStudy(result, have?.result))
        // 问的时候不知道读音的，按回答里的读音存
        const at = have?.key ?? cardKey({ ...want, reading: want.reading || readingFor(want.kind, result) })
        show({ part: result })
        return { result, undo: await save(rowOf(at, result, answer)) }
      })
    },
    /** 存着的回答。打字查的词，有词条也算 */
    async stored(want: Pick<TextAsk, 'text' | 'native'>, lang: string, place: { bookId: string; sentenceId: string } | null): Promise<LookupResult | null> {
      const row = await find(askKey(want.native, want.text, place))
      if (row?.result || place) return row?.result ?? null
      for (const kind of ['word', 'phrase'] as const) {
        const name = { native: want.native, lang, kind, text: want.text, reading: '', sort: '' }
        const found = await findCard(name)
        if (found?.result) return found.result
      }
      return null
    },
    /** 打字、选字问的 */
    text(want: TextAsk, kind: 'word' | 'sentence', { place, bookId, fresh = false }: { place: { bookId: string; sentenceId: string } | null; bookId: string | null; fresh?: boolean }): Promise<Got> {
      const key = askKey(want.native, want.text, place)
      return once(key, fresh, async (show) => {
        const have = (await find(key))?.result
        if (have && !fresh) return { result: have, undo: nothing }
        const { result: incoming, answer } = await request(textPrompt(want), { kind, forced: want.forced, query: want.text, native: want.native }, 600 + want.text.length * 40, bookId, (part) => show({ part }))
        const result = preserveStudy(incoming, have)
        show({ part: result })
        const row = rowOf(key, result, answer)
        // 单词和短语也当词条存，在书里点到时不用再问。从书里选的字说的是那一句，不算
        if (!place && (result.kind === 'word' || result.kind === 'phrase')) {
          const sort = result.kind === 'word' ? wordClass(result) : ''
          const name = { native: want.native, lang: result.lang, kind: result.kind, text: result.query, reading: readingFor(result.kind, result), sort: sort === 'other' ? '' : sort }
          return { result, undo: await save(row, { card: { name, fresh } }) }
        }
        return { result, undo: await save(row) }
      })
    },
    /** 没有密钥的时候也能重看查过的图片 */
    async storedPicture(image: string, native: string): Promise<Got | null> {
      const result = (await find(imageKey(native, image)))?.result
      return result ? { result, undo: nothing } : null
    },
    /** 一张图片 */
    picture(image: string, native: string, fresh = false): Promise<Got> {
      const key = imageKey(native, image)
      return once(key, fresh, async (show) => {
        const have = fresh ? undefined : (await find(key))?.result
        if (have) return { result: have, undo: nothing }
        const { result, answer } = await request(picturePrompt(native), { kind: 'image', query: '', native, image }, ABOUT.picture, null, (part) => show({ part }), [image])
        const row = rowOf(key, { ...result, image }, answer)
        show({ part: result })
        const undo = await save(row, { image })
        return { result: row.result ?? result, undo }
      })
    },
    talkOf: (native: string, r: Pick<LookupResult, 'lang' | 'kind' | 'query'>, question: string) => `${talkKey(native, r)}#${question}`,
    /** 接着问，边写边看，问过的留着 */
    talk(r: Pick<LookupResult, 'lang' | 'kind' | 'query' | 'reading' | 'meaning' | 'note'>, question: string, { native, bookId, around }: About): Promise<void> {
      const key = talkKey(native, r)
      const id = this.talkOf(native, r, question)
      return once(id, false, async (show) => {
        const waiting = questions.get(id)
        if (waiting !== undefined) return show({ text: waiting })
        const talks = (await readPaid(() => table.answer(key)))?.talks ?? []
        const prompt = talkPrompt(r, native, around, talks, question)
        const next = async () => {
          const answer = await ask(prompt, { pace: 'now', bookId, about: ABOUT.talk }, (text) => show({ text }))
          if (answer.finish === 'content') throw new Error('content')
          if (answer.finish === 'cut') throw new Error('openrouter.busy')
          if (!answer.text.trim()) throw new Error('explain.bad')
          return answer
        }
        let answer = await next()
        if (wrongTarget(answer.text, native)) {
          show({ text: '' })
          const second = await next()
          if (wrongTarget(second.text, native)) throw new Error('explain.bad')
          answer = { ...second, cost: answer.cost + second.cost }
        }
        const text = answer.text.trim()
        show({ text })
        keep()
        questions.set(id, text)
        await saveLocally('lookup', async () => {
          await table.changeAnswer(key, (old) => ({ talks: [...old.talks, { question, answer: text }], cost: old.cost + answer.cost, model: answer.model, madeAt: now() }), rowOf(key, null, { model: answer.model, cost: 0 }))
          questions.delete(id)
        })
      })
    },
    /** 本来就有答案的问题，也和问过的放在一起 */
    keepTalk: (native: string, r: Pick<LookupResult, 'lang' | 'kind' | 'query'>, talk: Talk): Promise<void> => table.changeAnswer(talkKey(native, r), (old) => ({ talks: [...old.talks.filter((x) => x.question !== talk.question), talk] }), rowOf(talkKey(native, r), null, { model: '', cost: 0 })),
    /** 删掉一条问答。返回放回去的函数 */
    async dropTalk(native: string, r: Pick<LookupResult, 'lang' | 'kind' | 'query'>, question: string): Promise<Undo> {
      const key = talkKey(native, r)
      const old = await table.answer(key)
      if (!old) return nothing
      return table.putAnswers([{ ...old, talks: old.talks.filter((x) => x.question !== question) }])
    },
    /** 没有做成的，不再记着 */
    forgive(which: (code: string) => boolean): void {
      for (const [key, a] of Object.entries(answering.getState())) if (a.code && which(a.code)) drop(key)
    },
    forget: (key: string): void => {
      if (answering.getState()[key]?.code) drop(key)
    },
  }
}
export type Answerer = ReturnType<typeof createAnswerer>
