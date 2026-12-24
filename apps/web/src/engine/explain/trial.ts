import { language } from '@yuibook/languages'
import type { LookupResult } from '@yuibook/shared'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { codeOf } from '../send.ts'
import type { Ask } from './ask.ts'
import { isUsable, readEntry, textPrompt } from './entry.ts'

/** 用一个模型试一句的结果 */
export interface Trial {
  state: 'running' | 'done' | 'failed'
  lang: string
  native: string
  /** 到写出第一个字、全部写完，各多少毫秒 */
  first?: number
  total?: number
  cost?: number
  result?: LookupResult
  code?: string
}
export interface Trier {
  /** 每个模型最近一次试的，比着看。关掉应用就没有了 */
  trials: StoreApi<Record<string, Trial>>
  run(model: string, lang: string, native: string): Promise<void>
}
/** 选模型时试一句：每个模型都用同一句话，看多快、多少钱、写得怎样。不存，每次都真的去问 */
export function createTrier(ask: Ask, now: () => number = () => performance.now()): Trier {
  const trials = createStore<Record<string, Trial>>(() => ({}))
  const active = new Map<string, symbol>()
  return {
    trials,
    async run(model, lang, native) {
      const old = trials.getState()[model]
      if (old?.state === 'running' && old.native === native) return
      const request = Symbol()
      active.set(model, request)
      const show = (it: Omit<Trial, 'lang' | 'native'>) => {
        if (active.get(model) === request) trials.setState({ [model]: { lang, native, ...it } })
      }
      show({ state: 'running' })
      const { trial } = language(lang).explain
      const known = { kind: 'sentence', query: trial, lang, native } as const
      const from = now()
      let first: number | undefined
      const read = (text: string) => {
        const it = readEntry(text, known)
        return it ? { result: it.result } : {}
      }
      try {
        const answer = await ask(textPrompt({ text: trial, native, around: [] }), { pace: 'now', bookId: null, about: 400 }, (text) => {
          first ??= now() - from
          show({ state: 'running', first, ...read(text) })
        })
        const total = now() - from
        const got = read(answer.text)
        if (!got.result || !isUsable(got.result, native)) throw new Error('explain.bad')
        show({ state: 'done', first: first ?? total, total, cost: answer.cost, ...got })
      } catch (error) {
        show({ state: 'failed', code: codeOf(error) })
      } finally {
        if (active.get(model) === request) active.delete(model)
      }
    },
  }
}
