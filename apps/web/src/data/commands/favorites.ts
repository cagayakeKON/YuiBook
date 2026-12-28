import { contextOf, type FavoriteRecord, favoriteRecord, hasSource, lookupResult, newTag, noteOn, preserveStudy, retagged, sourceKey, sourcesOf, withSources } from '@yuibook/shared'
import { z } from 'zod'
import type { Write } from '../db/index.ts'
import { defineCommand, drop, type PlanContext, patch, put } from './core.ts'

const ids = z.object({ ids: z.array(z.string()) })
export const favoriteDraft = favoriteRecord.omit({ v: true, updatedAt: true, createdAt: true })
export type FavoriteDraft = z.input<typeof favoriteDraft>

/** 收藏和写在它上面的笔记。别的设备上写的那一份（others）还没有选过的，留着 */
function withNote(c: PlanContext, favorite: FavoriteRecord, text: string): Write[] {
  const old = c.records.notes.get(favorite.id)
  const done = noteOn(favorite, old, text, c.now)
  return [put('favorites', done.favorite), ...(done.note ? [put('notes', done.note)] : old ? [drop('notes', favorite.id)] : [])]
}
const newest = (c: PlanContext, draft: z.output<typeof favoriteDraft>): FavoriteRecord => {
  const old = c.records.favorites.get(draft.id)
  // 谁加的、笔记什么时候改的，草稿里没有，接着用原来的
  const kept = { ...(old?.review !== undefined && { review: old.review }), ...(old?.by && { by: old.by, appId: old.appId }), ...(old?.notedAt && { notedAt: old.notedAt }) }
  return { ...draft, ...kept, v: 1, updatedAt: c.now, createdAt: old?.createdAt ?? c.now, sample: false } as FavoriteRecord
}

export const setWordReview = defineCommand({
  name: 'favorite.review',
  description: '设置单词收藏的待复习标记',
  input: z.object({ id: z.string(), review: z.boolean() }),
  plan(c, { id, review }) {
    const word = c.records.favorites.get(id)
    if (word?.kind !== 'word' || Boolean(word.review) === review) return []
    return [put('favorites', { ...word, review, updatedAt: c.now })]
  },
})

export const addFavorite = defineCommand({
  name: 'favorite.add',
  description: '收藏一个单词、一句话或一个语法，带着原句',
  input: favoriteDraft,
  plan(c, x) {
    const saved = c.records.favorites.get(x.id)
    const fresh = newest(c, x)
    if (!saved) return [put('favorites', fresh)]
    if (hasSource(saved, fresh)) return []
    return [put('favorites', { ...withSources(saved, [contextOf(fresh), ...sourcesOf(saved)]), sample: false })]
  },
})
export const removeSource = defineCommand({
  name: 'favorite.removeSource',
  description: '只取消指定出处，移除最后一处时一并删除笔记',
  input: z.object({ id: z.string(), key: z.string(), updatedAt: z.number() }),
  plan(c, x) {
    const f = c.records.favorites.get(x.id)
    if (!f || f.updatedAt !== x.updatedAt) return []
    const left = sourcesOf(f).filter((s) => sourceKey(s) !== x.key)
    if (left.length) return [put('favorites', withSources(f, left))]
    return [drop('favorites', f.id), ...(c.records.notes.has(f.id) ? [drop('notes', f.id)] : [])]
  },
})
export const removeFavorites = defineCommand({
  name: 'favorite.remove',
  description: '取消收藏，写在上面的笔记一起去掉',
  input: ids,
  plan: (c, x) => x.ids.flatMap((id) => (c.records.favorites.has(id) ? [drop('favorites', id), ...(c.records.notes.has(id) ? [drop('notes', id)] : [])] : [])),
})
export const saveFavorite = defineCommand({
  name: 'favorite.save',
  description: '新增或编辑一条收藏：内容、读音、意思、笔记、标签。改了内容会换编号，replaces 是旧的那条',
  input: z.object({ favorite: favoriteDraft, note: z.string(), replaces: z.string().optional() }),
  plan(c, { favorite, note, replaces }) {
    const moved = replaces && replaces !== favorite.id ? replaces : undefined
    const old = moved ? c.records.favorites.get(moved) : undefined
    let record = newest(c, favorite)
    const current = c.records.favorites.get(record.id)
    if (current && !moved) {
      const key = sourceKey(record)
      const contexts = sourcesOf(current)
      const oldContext = contexts.find((s) => sourceKey(s) === key)
      if (oldContext && (oldContext.meaning !== record.meaning || oldContext.detail !== record.detail)) record.manual = true
      if (!oldContext) contexts.push(contextOf(record))
      record = withSources(
        record,
        contexts.map((s) => (sourceKey(s) === key ? contextOf(record) : s)),
      )
    }
    return [...(moved ? [drop('favorites', moved), ...(c.records.notes.has(moved) ? [drop('notes', moved)] : [])] : []), ...withNote(c, old ? { ...record, createdAt: old.createdAt } : record, note)]
  },
})
export const setNote = defineCommand({
  name: 'note.set',
  description: '写笔记。还没有收藏的，先收藏再写',
  input: z.object({ favorite: favoriteDraft, text: z.string() }),
  plan(c, x) {
    const favorite = c.records.favorites.get(x.favorite.id) ?? (x.text.trim() ? newest(c, x.favorite) : null)
    return favorite ? withNote(c, favorite, x.text) : []
  },
})
export const chooseNote = defineCommand({
  name: 'note.choose',
  description: '两台设备上的笔记不一样时，选一份，或者接在一起。选好以后只留这一份',
  input: z.object({ id: z.string(), text: z.string() }),
  plan(c, { id, text }) {
    const old = c.records.notes.get(id)
    if (!old) return []
    const { others: _, otherAuthors, by, appId, ...note } = old
    const author = text === old.text ? { by, appId } : otherAuthors?.find((o) => o.text === text)
    // 合并两份或改写文字按用户编辑保护，选回某个原稿时保留作者。
    return [put('notes', { ...note, ...(author?.by && { by: author.by, appId: author.appId }), text, updatedAt: c.now }), ...patch(c, 'favorites', id, { notedAt: c.now, sample: false })]
  },
})
export const fillFavorites = defineCommand({
  name: 'favorite.fill',
  description: '收藏时还没有解释的，解释到了补上意思和译文。用户自己写的不动',
  input: z.object({ list: z.array(z.object({ id: z.string(), key: z.string().optional(), meaning: z.string(), detail: z.string(), translation: z.string(), result: lookupResult.optional() })) }),
  plan(c, x) {
    const filled = new Map<string, FavoriteRecord>()
    for (const item of x.list) {
      const f = filled.get(item.id) ?? c.records.favorites.get(item.id)
      if (!f) continue
      let changed = false
      const next = sourcesOf(f).map((s) => {
        if ((item.key && sourceKey(s) !== item.key) || s.manual) return s
        changed = true
        return { ...s, meaning: s.meaning || item.meaning, detail: s.detail || item.detail, sentence: s.sentence && { ...s.sentence, translation: s.sentence.translation || item.translation }, result: item.result ? preserveStudy(item.result, s.result) : s.result }
      })
      if (changed) filled.set(f.id, withSources(f, next))
    }
    return [...filled.values()].map((f) => put('favorites', f))
  },
})
export const clearSampleFavorites = defineCommand({
  name: 'favorite.clearSamples',
  description: '清空示例收藏',
  input: z.object({}),
  plan: (c) => [...c.records.favorites.values()].filter((f) => f.sample).flatMap((f) => [drop('favorites', f.id), ...(c.records.notes.has(f.id) ? [drop('notes', f.id)] : [])]),
})

export const createTag = defineCommand({
  name: 'tag.create',
  description: '新建标签，可以同时加到几条收藏上',
  input: z.object({ id: z.string(), name: z.string().trim().min(1), favorites: z.array(z.string()).default([]) }),
  plan: (c, x) => [
    put('tags', newTag(c.records.tags.values(), x, c.now)),
    ...x.favorites.flatMap((f) => {
      const old = c.records.favorites.get(f)
      return old ? [put('favorites', retagged(old, { add: [x.id] }, c.now))] : []
    }),
  ],
})
export const tagFavorites = defineCommand({
  name: 'favorite.tag',
  description: '给几条收藏加上或去掉标签',
  input: ids.extend({ add: z.array(z.string()), remove: z.array(z.string()) }),
  plan: (c, x) =>
    x.ids.flatMap((id) => {
      const old = c.records.favorites.get(id)
      return old ? [put('favorites', retagged(old, x, c.now))] : []
    }),
})
export const saveTags = defineCommand({
  name: 'tag.save',
  description: '改名、排序、删除标签。删掉标签不会删掉收藏；merged 是并进另一个标签的，收藏跟着换过去',
  input: z.object({ tags: z.array(z.object({ id: z.string(), name: z.string().trim().min(1) })), merged: z.record(z.string(), z.string()).default({}) }),
  plan(c, x) {
    const kept = new Set(x.tags.map((t) => t.id))
    const gone = [...c.records.tags.keys()].filter((id) => !kept.has(id))
    const moved = (id: string) => (gone.includes(id) ? (x.merged[id] ?? null) : id)
    return [
      ...x.tags.map((t, order) => put('tags', { id: t.id, v: 1, updatedAt: c.now, name: t.name, order })),
      ...gone.map((id) => drop('tags', id)),
      ...[...c.records.favorites.values()].filter((f) => f.tags.some((t) => gone.includes(t))).flatMap((f) => patch(c, 'favorites', f.id, { tags: [...new Set(f.tags.map(moved).filter((t) => t !== null))] })),
    ]
  },
})
