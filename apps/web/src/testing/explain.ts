import { language } from '@yuibook/languages'
import { tokenHashOf, type Word } from '@yuibook/shared'
import { createExplainTable, createLedger, explainKey } from '../data/index.ts'
import { createAsk } from '../engine/explain/ask.ts'
import type { Job } from '../engine/explain/make.ts'
import type { Line } from '../engine/explain/prompt.ts'
import type { Chat, Told } from '../engine/openrouter/chat.ts'

/** 几个词拼成一句。写成“词/词性”，没有写的是名词；“词/词性/读音/原形” */
export function lineOf(id: string, source: string): Line {
  let text = ''
  const words = source.split(' ').map((part): Word => {
    const [surface = '', pos = 'NOUN', reading, lemma = surface] = part.split('/')
    const at: [number, number] = [text.length, text.length + surface.length]
    text += surface
    return { at, lemma, pos: (pos || 'NOUN') as Word['pos'], ...(reading ? { reading } : {}), meaning: '', note: '' }
  })
  return { id, text, words, tokenHash: tokenHashOf(words) }
}
export const PHONE = lineOf('c001-0001', '電話//でんわ を/ADP かける/VERB 。/PUNCT')
export const GLASSES = lineOf('c001-0002', '眼鏡//めがね を/ADP かけ/VERB//かける た/AUX 。/PUNCT')
export const LOCK = lineOf('c001-0003', '鍵//かぎ を/ADP かけ/VERB//かける て/PART 寝る/VERB 。/PUNCT')
export const TACT = lineOf('c001-0004', '彼女/PRON は/ADP 気 が/ADP 利く/VERB 。/PUNCT')

interface Item {
  translation?: string
  words?: Record<string, string>
  phrases?: { from: number; to: number; m: string }[]
  structure?: string
  grammar?: { title: string; m: string }[]
  fixes?: { n: number; why: string; l: string; r: string; p: string }[]
  recuts?: { from: number; to: number; words: { t: string; r: string; l: string; k: string; p: string; m: string; spoken: boolean }[] }[]
}
/** 照请求里的句子写一份回答：每个带星号的词都有意思。change 可以改掉其中几句 */
export function answerTo(user: string, change: (text: string, n: number) => Item | null = () => ({})): string {
  const explain = user.split('\n\nAfter:')[0]?.split('Explain:\n')[1] ?? ''
  const sentences = [...explain.matchAll(/^\[(\d+)\] (.*)\n(.*)$/gm)].flatMap(([, n = '', text = '', list = '']) => {
    const mine = change(text, Number(n))
    if (!mine) return []
    const words = [...list.matchAll(/(\d+)\*([^\s(=]+)/g)].map(([, i, word = '']) => ({ n: Number(i), m: mine.words?.[word] ?? `${language('ja').code}的「${word}」` }))
    return [{ id: Number(n), translation: mine.translation ?? `第${n}句的译文`, words: words.filter((w) => w.m), fixes: mine.fixes ?? [], recuts: mine.recuts ?? [], phrases: mine.phrases ?? [], structure: mine.structure ?? '', grammar: mine.grammar ?? [] }]
  })
  return JSON.stringify({ sentences })
}

let n = 0
/** 假的文本模型。记下收到过什么；怎么回答可以换掉，默认每个词都有意思 */
export function fakeText(more: { price?: number } = {}, name = `text-${++n}`) {
  const asked: Chat[] = []
  const table = createExplainTable(name)
  const ledger = createLedger(`${name}-usage`)
  const service = {
    /** 对方怎么回答。写到一半的内容用 onText 给 */
    answer: async (ask: Chat, _onText: (text: string) => void): Promise<Partial<Told>> => ({ text: answerTo(textOf(ask)) }),
  }
  const ask = createAsk({
    ledger,
    async chat(it, onText = () => undefined) {
      asked.push(it)
      const id = `gen-${asked.length}`
      return { text: '', finish: 'done', id, spent: { input: 100, output: 50, cached: 0, reasoning: 20, cost: more.price ?? 0.01 }, ...(await service.answer(it, onText)) }
    },
    model: async () => ({ id: 'google/text', least: 'low', capped: true, sees: true, flex: true, price: { input: 0.000001, output: 0.00001 } }),
    onGuess: () => undefined,
  })
  let time = 0
  const now = () => ++time
  return { asked, table, ledger, service, ask, now, told: [] as string[], texts: () => asked.map(textOf) }
}
export const textOf = (ask: Chat): string => ask.user.flatMap((p) => ('text' in p ? [p.text] : [])).join('')
export type FakeText = ReturnType<typeof fakeText>
/** 一句或几句的任务 */
export const jobOf = (lines: readonly Line[], bookId = 'b1'): Job => ({ lang: 'ja', native: 'zh-Hans', title: '书', author: '', before: [], after: [], names: [], lines, bookId, keyOf: (l) => explainKey(bookId, 'zh-Hans', l) })
