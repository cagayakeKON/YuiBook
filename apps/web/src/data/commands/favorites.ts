import { type FavoriteRecord, favoriteRecord } from '@yuibook/shared'
import { z } from 'zod'
import type { Write } from '../db/index.ts'
import { defineCommand, drop, type PlanContext, patch, put } from './core.ts'

const ids = z.object({ ids: z.array(z.string()) })
export const favoriteDraft = favoriteRecord.omit({ v: true, updatedAt: true, createdAt: true })
export type FavoriteDraft = z.input<typeof favoriteDraft>

const noteWrite = (c: PlanContext, id: string, text: string): Write[] => (text.trim() ? [put('notes', { id, v: 1, updatedAt: c.now, text })] : c.records.notes.has(id) ? [drop('notes', id)] : [])
const newest = (c: PlanContext, draft: z.output<typeof favoriteDraft>): FavoriteRecord => {
  const old = c.records.favorites.get(draft.id)
  return { ...draft, v: 1, updatedAt: c.now, createdAt: old?.createdAt ?? c.now, sample: false } as FavoriteRecord
}

export const addFavorite = defineCommand({
  name: 'favorite.add',
  description: '收藏一个单词、一句话或一个语法，带着原句',
  input: favoriteDraft,
  plan: (c, x) => [put('favorites', newest(c, x))],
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
    const record = newest(c, favorite)
    return [...(moved ? [drop('favorites', moved), ...(c.records.notes.has(moved) ? [drop('notes', moved)] : [])] : []), put('favorites', old ? { ...record, createdAt: old.createdAt } : record), ...noteWrite(c, favorite.id, note)]
  },
})
export const setNote = defineCommand({
  name: 'note.set',
  description: '写笔记。还没有收藏的，先收藏再写',
  input: z.object({ favorite: favoriteDraft, text: z.string() }),
  plan: (c, x) => [...(c.records.favorites.has(x.favorite.id) ? patch(c, 'favorites', x.favorite.id, { sample: false }) : x.text.trim() ? [put('favorites', newest(c, x.favorite))] : []), ...noteWrite(c, x.favorite.id, x.text)],
})
export const fillFavorites = defineCommand({
  name: 'favorite.fill',
  description: '收藏时还没有解释的，解释到了补上意思和译文。用户自己写的不动',
  input: z.object({ list: z.array(z.object({ id: z.string(), meaning: z.string(), detail: z.string(), translation: z.string() })) }),
  plan: (c, x) =>
    x.list.flatMap(({ id, translation, ...rest }) => {
      const old = c.records.favorites.get(id)
      return old ? patch(c, 'favorites', id, { ...rest, sentence: old.sentence && { ...old.sentence, translation } }) : []
    }),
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
    put('tags', { id: x.id, v: 1, updatedAt: c.now, name: x.name, order: Math.max(0, ...[...c.records.tags.values()].map((t) => t.order)) + 1 }),
    ...x.favorites.flatMap((f) => {
      const old = c.records.favorites.get(f)
      return old ? patch(c, 'favorites', f, { tags: [...old.tags, x.id], sample: false }) : []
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
      if (!old) return []
      const tags = [...new Set([...old.tags, ...x.add])].filter((t) => !x.remove.includes(t))
      return patch(c, 'favorites', id, { tags, sample: false })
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
