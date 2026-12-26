import { z } from 'zod'
import { grammarTag } from './content.ts'
import { favoriteId } from './ids.ts'
import { type FavoriteRecord, favoriteKinds, favoriteRecord, type RecordOf } from './records.ts'

/** 只看记录、不看正文就能做的改动。应用的命令和服务器的 MCP 工具用同一份 */

type NoteRecord = RecordOf['notes']
type TagRecord = RecordOf['tags']

/** 外面的 AI 存的一条。单词的 text 要是原形；读音的写法和书里的一样（日语是平假名），由调用的一边先整理好 */
export const newItem = z.object({
  kind: z.enum(favoriteKinds).default('word'),
  lang: z.string().min(1),
  explainLang: z.string().optional(),
  text: z.string().trim().min(1),
  reading: z.string().trim().default(''),
  meaning: z.string().trim().min(1),
  detail: z.string().trim().default(''),
  pos: grammarTag.pos,
  /** 例句是 AI 给的，不当成书里的原句 */
  example: z.object({ text: z.string(), translation: z.string() }).nullable().default(null),
  /** 标签的编号 */
  tags: z.array(z.string()).default([]),
})
export type NewItem = z.input<typeof newItem>

/** 写法一样、读音对得上就是同一条。有一边没有写读音，写法一样就算 */
const sameItem = (f: FavoriteRecord, w: { kind: string; lang: string; text: string; reading: string }): boolean => {
  const readings = [f.reading, f.own.reading].filter(Boolean)
  return f.kind === w.kind && f.lang === w.lang && f.text.trim() === w.text && (!w.reading || !readings.length || readings.includes(w.reading))
}

/**
 * AI 直接存进收藏：只加没有的，已经收藏过的一个字都不动。
 * added 是要存的记录，had 是本来就有的那几条的编号。
 */
export function addNew(favorites: Iterable<FavoriteRecord>, items: readonly NewItem[], { by, now }: { by: string; now: number }): { added: FavoriteRecord[]; had: string[] } {
  const all = [...favorites]
  const added: FavoriteRecord[] = []
  const had: string[] = []
  for (const { example, ...item } of items.map((w) => newItem.parse(w))) {
    const id = favoriteId(item.kind, item.lang, item.text, item.kind === 'word' ? item.reading : '')
    const old = all.find((f) => f.id === id || sameItem(f, item))
    if (old) {
      if (!added.includes(old)) had.push(old.id)
      continue
    }
    const record = favoriteRecord.parse({ ...item, id, updatedAt: now, by, sentence: example, source: { from: 'own' }, createdAt: now })
    all.push(record)
    added.push(record)
  }
  return { added, had: [...new Set(had)] }
}

/** 在一条收藏上写笔记，空的就是去掉。by 是谁写的，用户自己写的不带；改过 AI 写的，就算用户的 */
export function noteOn(favorite: FavoriteRecord, old: NoteRecord | undefined, text: string, now: number, by?: string): { favorite: FavoriteRecord; note: NoteRecord | null } {
  const { by: _, appId: __, ...kept } = old ?? {}
  const wrote = text.trim() !== '' && text !== old?.text
  return {
    favorite: { ...favorite, sample: false, updatedAt: now, ...(wrote && { notedAt: now }) },
    note: text.trim() ? { ...kept, id: favorite.id, v: 1, updatedAt: now, text, ...(by ? { by } : !wrote && old?.by ? { by: old.by, appId: old.appId } : {}) } : null,
  }
}
/** 用户自己写过的、还有两份没有选的，AI 不能盖掉 */
export const aiMayNote = (old: NoteRecord | undefined): boolean => !old || (!!old.by && !old.others?.length)

export const retagged = (favorite: FavoriteRecord, { add = [], remove = [] }: { add?: readonly string[]; remove?: readonly string[] }, now: number): FavoriteRecord => ({
  ...favorite,
  tags: [...new Set([...favorite.tags, ...add])].filter((t) => !remove.includes(t)),
  sample: false,
  updatedAt: now,
})
export const newTag = (tags: Iterable<TagRecord>, { id, name }: { id: string; name: string }, now: number): TagRecord => ({ id, v: 1, updatedAt: now, name, order: Math.max(0, ...[...tags].map((t) => t.order)) + 1 })
