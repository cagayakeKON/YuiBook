import { isNativeLang, type NativeCode } from '@yuibook/languages'
import { audioTrack, type BookRecord, bookCover, bookLook, bookRecord } from '@yuibook/shared'
import { z } from 'zod'
import { bodyOf } from '../queries/shelf.ts'
import { defineCommand, drop, type PlanContext, patch, put } from './core.ts'

const id = { bookId: z.string() }
const anchor = (c: PlanContext, id: string, sentence: string | null) => {
  const book = sentence && c.library.book(id)
  if (!book || !sentence) return null
  const text = book.sentences[book.indexOf(sentence)]?.text
  return text && text.length <= 32000 ? text : null
}
const progress = (c: PlanContext, bookId: string, change: { sentenceId: string | null; on?: string | undefined; at?: number | undefined } | { openedAt: number }) => {
  const { on: before, ...old } = c.records.progress.get(bookId) ?? { sentenceId: null, openedAt: 0 }
  // 在哪种设备上读到的，跟着位置一起换；支持合并后台进度时保留原事件时间戳
  if ('sentenceId' in change) {
    const ts = change.at ?? c.now
    const { on, at: _at, ...rest } = change
    return put('progress', { id: bookId, v: 1, ...old, ...rest, anchorText: anchor(c, bookId, change.sentenceId), readAt: ts, ...(on && { on }), updatedAt: ts })
  }
  return put('progress', { id: bookId, v: 1, ...old, ...change, ...(before && { on: before }), updatedAt: c.now })
}

export const openBook = defineCommand({
  name: 'book.open',
  description: '打开一本书，它排到“最近读过”的最前面',
  input: z.object(id),
  plan: (c, x) => [progress(c, x.bookId, { openedAt: c.now })],
})
export const setProgress = defineCommand({
  name: 'progress.set',
  description: '记下读到哪一句',
  input: z.object({ ...id, sentenceId: z.string(), on: z.string().optional(), at: z.number().optional() }),
  plan: (c, { bookId, ...x }) => {
    const cur = c.records.progress.get(bookId)
    if (cur?.sentenceId === x.sentenceId && cur.anchorText === anchor(c, bookId, x.sentenceId) && (x.at === undefined || (cur.readAt ?? cur.updatedAt) >= x.at)) return []
    return [progress(c, bookId, x)]
  },
})
export const restartBook = defineCommand({
  name: 'book.restart',
  description: '下次从第一句开始读',
  input: z.object(id),
  plan: (c, x) => [progress(c, x.bookId, { sentenceId: null })],
})
export const finishBook = defineCommand({
  name: 'book.finish',
  description: '标为读完，进度移到最后一句',
  input: z.object(id),
  plan(c, x) {
    const book = c.library.book(x.bookId)
    const last = book?.ids[bodyOf(book).to - 1]
    return last ? [progress(c, x.bookId, { sentenceId: last })] : []
  },
})
export const addBook = defineCommand({
  name: 'book.add',
  description: '把一本已经读好的书放上书架。以前移除过的，等于放回来；别的设备已经加过的，用那边的书名、封面和录音',
  input: z.object({ book: bookRecord }),
  plan: (c, x) => (c.records.books.get(x.book.id)?.removedAt === null ? [] : [put('books', { ...x.book, addedAt: c.now, removedAt: null, updatedAt: c.now })]),
})
export const saveVolumeGuess = defineCommand({
  name: 'book.volumeGuess',
  description: '保存书名对应的卷号识别结果',
  input: z.object({ ...id, title: z.string(), value: z.string().max(4) }),
  plan(c, { bookId, title, value }) {
    const book = c.library.book(bookId)
    if (!book || book.title !== title || book.record.volume || book.record.sample || book.record.volumeGuess?.title === title) return []
    return patch(c, 'books', bookId, { volumeGuess: { title, value } })
  },
})
export const updateBook = defineCommand({
  name: 'book.update',
  description: '改书名、卷号、作者、篇名或解释语言',
  input: z.object({ ...id, title: z.string().min(1).optional(), volume: z.string().max(4).optional(), author: z.string().optional(), section: z.string().optional(), explainLang: z.custom<NativeCode>(isNativeLang).optional() }),
  plan(c, { bookId, ...fields }) {
    const changes = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
    return Object.keys(changes).length ? patch(c, 'books', bookId, changes) : []
  },
})
export const setCover = defineCommand({
  name: 'book.cover',
  description: '换封面。整套颜色跟着封面走',
  input: z.object({ ...id, cover: bookCover, look: bookLook }),
  plan: (c, x) => patch(c, 'books', x.bookId, { cover: x.cover, look: x.look }),
})
export const removeBook = defineCommand({
  name: 'book.remove',
  description: '从书架上移除一本书。收藏都留着，放回来时自动接上',
  input: z.object(id),
  plan: (c, x) => patch(c, 'books', x.bookId, { removedAt: c.now }),
})
export const restoreSamples = defineCommand({
  name: 'book.restoreSamples',
  description: '把移除了的示例书放回书架',
  input: z.object({}),
  plan: (c) => [...c.records.books.values()].filter((b) => b.sample && b.removedAt !== null).flatMap((b) => patch(c, 'books', b.id, { removedAt: null })),
})
export const resetBook = defineCommand({
  name: 'book.reset',
  description: '示例书恢复原样：书名、封面和对原文的修改都还原',
  input: z.object({ original: bookRecord }),
  plan: (c, { original }) => [
    ...patch(c, 'books', original.id, { title: original.title, volume: original.volume ?? '', section: original.section, author: original.author, cover: original.cover, look: original.look } satisfies Partial<BookRecord>),
    ...[...c.records.edits.values()].filter((e) => e.bookId === original.id).map((e) => drop('edits', e.id)),
    ...[...c.records.timing_edits.values()].filter((t) => t.bookId === original.id).map((t) => drop('timing_edits', t.id)),
  ],
})
export const setVoice = defineCommand({
  name: 'book.voice',
  description: '选择听录音还是听朗读',
  input: z.object({ ...id, voice: z.enum(['recording', 'ai']) }),
  plan: (c, x) => patch(c, 'books', x.bookId, { voice: x.voice }),
})
export const setSpeaker = defineCommand({
  name: 'book.speaker',
  description: '这本书的朗读另选一种声音。null 是用设置里的',
  input: z.object({ ...id, voice: z.string().nullable() }),
  plan: (c, x) => patch(c, 'books', x.bookId, { speech: x.voice === null ? null : { voice: x.voice } }),
})
export const setAudio = defineCommand({
  name: 'book.audio',
  description: '给一本书配上录音，或者去掉录音',
  input: z.object({ ...id, audio: audioTrack.nullable() }),
  plan: (c, x) => patch(c, 'books', x.bookId, { audio: x.audio, voice: 'recording' }),
})
