import { hash, lookupRecord, wordId } from '@yuibook/shared'
import { z } from 'zod'
import { byLooked } from '../queries/results.ts'
import { defineCommand, drop, put } from './core.ts'

const KEEP = 60
export const lookupId = (lang: string, query: string): string => `${lang}:${query.length > 60 ? hash(query).toString(36) : query}`

export const rememberLookup = defineCommand({
  name: 'lookup.remember',
  description: '记下查过什么。同一个内容只留最近的一次',
  input: lookupRecord.pick({ lang: true, query: true, meaning: true, ref: true, explainLang: true, snapshot: true }).strip(),
  plan(c, x) {
    const id = lookupId(x.lang, x.query)
    const old = [...c.records.lookups.values()].filter((l) => l.id !== id).sort(byLooked)
    return [put('lookups', { id, v: 1, updatedAt: c.now, lookedAt: c.now, ...x }), ...old.slice(KEEP - 1).map((l) => drop('lookups', l.id))]
  },
})
export const forgetLookup = defineCommand({
  name: 'lookup.remove',
  description: '从查过的里删掉一条',
  input: z.object({ id: z.string() }),
  plan: (c, x) => (c.records.lookups.has(x.id) ? [drop('lookups', x.id)] : []),
})
export const clearLookups = defineCommand({
  name: 'lookup.clear',
  description: '清空查过的',
  input: z.object({}),
  plan: (c) => [...c.records.lookups.keys()].map((id) => drop('lookups', id)),
})
export const tapWord = defineCommand({
  name: 'word.tap',
  description: '记下点过哪个词、点过几次。以后的复习要用',
  input: z.object({ lang: z.string(), lemma: z.string(), reading: z.string(), bookId: z.string(), sentenceId: z.string() }),
  plan(c, x) {
    const id = wordId(x.lang, x.lemma, x.reading)
    return [put('words', { id, v: 1, updatedAt: c.now, ...x, count: (c.records.words.get(id)?.count ?? 0) + 1 })]
  },
})
