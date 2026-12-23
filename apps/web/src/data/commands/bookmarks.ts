import { bookmarkId } from '@yuibook/shared'
import { z } from 'zod'
import { defineCommand, drop, put } from './core.ts'

export const addBookmark = defineCommand({
  name: 'bookmark.add',
  description: '在一句话的地方夹一个书签',
  input: z.object({ bookId: z.string(), sentenceId: z.string() }),
  plan(c, x) {
    const id = bookmarkId(x.bookId, x.sentenceId)
    const book = c.library.book(x.bookId)
    if (!book || book.indexOf(x.sentenceId) < 0 || c.records.bookmarks.has(id)) return []
    return [put('bookmarks', { id, v: 1, updatedAt: c.now, ...x, text: book.sentences[book.indexOf(x.sentenceId)]?.text ?? '', createdAt: c.now })]
  },
})
export const removeBookmarks = defineCommand({
  name: 'bookmark.remove',
  description: '去掉书签',
  input: z.object({ ids: z.array(z.string()) }),
  plan: (c, x) => x.ids.flatMap((id) => (c.records.bookmarks.has(id) ? [drop('bookmarks', id)] : [])),
})
