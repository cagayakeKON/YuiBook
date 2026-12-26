import { language, nativeLanguages } from '@yuibook/languages'
import { addNew, type FavoriteRecord, favoriteId, favoriteKinds, type NewItem, posCodes } from '@yuibook/shared'
import { z } from 'zod'
import type { Caller } from '../apps/apps.ts'
import type { Records, Writing } from '../sync/records.ts'
import type { Changes } from './changes.ts'
import { NotReadable } from './reading.ts'

export const tagName = z.string().trim().min(1).max(40)
const explain = z.enum(nativeLanguages.map((l) => l.code))
const item = z.strictObject({
  kind: z.enum([...favoriteKinds, 'phrase']).default('word'),
  language: z.enum(['ja', 'en']),
  expectedExplainLang: explain.optional(),
  text: z.string().max(1000).trim().min(1).describe('Dictionary form of the word, complete phrase or sentence, or grammar pattern.'),
  reading: z.string().max(200).trim().default('').describe('Japanese kana of the dictionary form. Omit if uncertain. English pronunciation comes from the local dictionary.'),
  meaning: z.string().max(2000).trim().min(1).describe('One short meaning in context, or a complete sentence translation. Use the explanation language.'),
  detail: z.string().max(4000).trim().default('').describe('Optional. In the same language, explain usage, sentence structure or grammar attachment in 1–3 sentences.'),
  partOfSpeech: z.enum(posCodes).default('X').describe('UPOS code for a word. Use X if unsure.'),
  example: z
    .strictObject({ text: z.string().max(1000).trim().min(1), translation: z.string().max(1000).trim().min(1) })
    .optional()
    .describe('One example and its translation. Without a verified source this is an AI example. Omit for sentences.'),
  source: z
    .strictObject({ book: z.string().min(1).max(100), sentenceId: z.string().min(1).max(100) })
    .optional()
    .describe('Only with text:read. The sentence text or example must match book_read exactly.'),
})
// 公开完整字段说明，单条内容交给下方的校验器。避免 SDK 因一个错误拒绝整批。
export const addInput = z.strictObject({
  items: z
    .array(z.union([item, z.unknown()]))
    .min(1)
    .max(100),
  tags: z.array(tagName).max(5).default([]).describe('Applies to all new items, only when requested.'),
  expectedExplainLang: explain.optional(),
})
type Item = z.output<typeof item>
type Receipt = { index: number; status: 'invalid' | 'needs_reading' | 'saved' | 'already_saved' | 'duplicate_in_batch'; field?: string; reason?: string; id?: string; duplicateOf?: number; updated?: boolean; warning?: string }
type Source = { source: FavoriteRecord['source']; lang: string; explainLang: string }
type Tags = (names: string[], now: number) => { ids: string[]; writes: Writing[] }
export async function saveItems(input: z.output<typeof addInput>, who: Caller, own: string, records: Records, changes: Changes, tagsFor: Tags, verify: (i: Item) => Promise<Source>, unchanged: () => boolean) {
  const results: Receipt[] = input.items.map((_, index) => ({ index, status: 'invalid' }))
  const wrong: { text: string; reason: string }[] = []
  const saved: { id: string; text: string }[] = []
  const alreadySaved: string[] = []
  const good: { i: Item; receipt: Receipt; newItem: NewItem; source?: Source }[] = []
  const version = records.lastOf(who.account)
  function reject(r: Receipt, text: string, field: string, reason: string) {
    r.field = field
    r.reason = reason
    wrong.push({ text, reason })
  }
  const group = (i: Item) => JSON.stringify([i.kind === 'phrase' ? 'word' : i.kind, i.language, i.text])
  const readings = new Map<string, Set<string>>()
  for (const r of results) {
    const raw = input.items[r.index]
    const parsed = item.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const field = issue?.path.join('.') || 'item'
      const text = raw && typeof raw === 'object' && 'text' in raw && typeof raw.text === 'string' ? raw.text.slice(0, 1000) : ''
      reject(r, text, field, issue?.code === 'too_small' ? `${field} is empty` : `${field}: ${issue?.message ?? 'Check value'}`)
      continue
    }
    const i = parsed.data
    const { kind, language: lang, text } = i
    let source: Source | undefined
    if (i.source) {
      try {
        source = await verify(i)
      } catch (e) {
        if (!(e instanceof NotReadable)) throw e
        reject(r, text, 'source', 'Verify book, permission, reading position and exact quote.')
        continue
      }
    }
    const explainLang = source?.explainLang ?? own
    if ((i.expectedExplainLang && i.expectedExplainLang !== explainLang) || (input.expectedExplainLang && input.expectedExplainLang !== explainLang)) {
      reject(r, text, 'expectedExplainLang', 'Explanation language changed. Recheck preferences before saving.')
      continue
    }
    if ((source && source.lang !== lang) || (lang === 'en' && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text))) {
      reject(r, text, 'language', 'Check the language of the text.')
      continue
    }
    if (kind === 'sentence' && i.example) {
      reject(r, text, 'example', 'Use text as the sentence and meaning as its translation.')
      continue
    }
    const reading = kind === 'word' && lang === 'ja' ? language(lang).speech.plain(i.reading) : ''
    if (reading && !/^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u.test(reading)) {
      reject(r, text, 'reading', 'Use kana for the Japanese dictionary form.')
      continue
    }
    if (i.reading && !reading) r.warning = 'Reading ignored. English uses the local dictionary.'
    if (!i.expectedExplainLang && !input.expectedExplainLang) r.warning = [r.warning, `Check explanation language: ${explainLang}`].filter(Boolean).join(' ')
    const variants = readings.get(group(i)) ?? new Set<string>()
    if (reading) variants.add(reading)
    readings.set(group(i), variants)
    good.push({ i, receipt: r, source, newItem: { kind: kind === 'phrase' ? 'word' : kind, lang, explainLang, text, reading, meaning: i.meaning, detail: i.detail, pos: kind === 'word' ? i.partOfSpeech : 'X', example: i.example ?? null } })
  }
  changes.save(who, (now) => {
    if (records.lastOf(who.account) !== version || !unchanged()) throw new NotReadable('The book or position changed. Nothing was saved. Read again.')
    const originals = records.matching(
      who.account,
      good.map((g) => g.i.text),
    )
    const made = tagsFor(input.tags, now)
    const writes: Writing[] = []
    const known = new Map<string, number>()
    const old = originals.filter((f) => !f.sample)
    // 先分组，再处理没有读音的项。输入顺序只影响回执顺序。
    for (const { i, newItem: n, receipt: r, source } of good) {
      const variants = readings.get(group(i)) as Set<string>
      const candidates = old.filter((f) => f.text === i.text && f.lang === i.language && f.kind === n.kind)
      for (const o of candidates) if (o.own.reading || o.reading) variants.add(o.own.reading ?? o.reading)
      if ((!n.reading && variants.size > 1) || (n.reading && candidates.some((f) => !f.reading && !f.own.reading))) {
        r.status = 'needs_reading'
        reject(r, i.text, 'reading', 'Ambiguous reading. Confirm the intended entry before retrying.')
        continue
      }
      if (!n.reading && variants.size === 1) n.reading = [...variants][0] ?? ''
      const id = favoriteId(n.kind ?? 'word', n.lang, n.text, n.reading)
      const first = known.get(id)
      if (first !== undefined) {
        r.status = 'duplicate_in_batch'
        r.duplicateOf = first
        continue
      }
      if (records.locked(who.account, 'favorites', id)) {
        reject(r, i.text, 'text', 'Unsupported record version. Left unchanged.')
        continue
      }
      const at = records.get(who.account, 'favorites', id)
      const { added } = addNew(at && !at.sample ? [...candidates, at] : candidates, [{ ...n, tags: made.ids }], { by: who.name, now })
      const f = added[0]
      known.set(id, r.index)
      if (!f) {
        alreadySaved.push(i.text)
        r.status = 'already_saved'
        r.updated = false
        continue
      }
      if (i.kind === 'phrase') f.type = 'phrase'
      if (source) {
        f.source = source.source
        if (i.kind === 'sentence') f.sentence = { text: i.text, translation: i.meaning }
      }
      f.appId = who.app
      if (at?.sample) {
        f.tags = [...new Set([...at.tags, ...f.tags])]
        f.own = at.own
      }
      writes.push({ collection: 'favorites', record: f })
      saved.push({ id: f.id, text: i.text })
      r.id = f.id
      r.status = 'saved'
    }
    if (!writes.length) return null
    return { kind: writes.every((w) => w.collection === 'favorites' && w.record.kind === 'word') ? 'words' : 'add', count: writes.length, writes: [...made.writes, ...writes] }
  })
  return { received: results.length, savedCount: saved.length, results, ...(saved.length && { saved }), ...(wrong.length && { notSaved: wrong }), ...(alreadySaved.length && { alreadySaved }) }
}
