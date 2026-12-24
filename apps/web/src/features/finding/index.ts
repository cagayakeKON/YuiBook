import { useEffect, useMemo, useState } from 'react'
import { type Book, type Found, finder, findSentences, useData } from '../../data/index.ts'
import { handleFailure } from '../../errors.ts'

const PAUSE = 160
const NOTHING: Found[] = []
/** 没有读进来的章，一本一本地找。key 变了就重新找 */
function useFar(key: string, books: readonly Book[], find: (book: Book, failed: (error?: unknown) => void) => Promise<Found[]>) {
  const [attempt, retry] = useState(0)
  const [far, setFar] = useState({ key: '', list: NOTHING, incomplete: false, books, attempt: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: find 每次都是新的，由 key 决定要不要重新找
  useEffect(() => {
    if (!key || !books.length) return
    let live = true
    const timer = setTimeout(async () => {
      const list: Found[] = []
      let incomplete = false
      let first: unknown
      const failed = (error?: unknown) => {
        first ??= error
        incomplete = true
      }
      for (const book of books) {
        try {
          const more = await find(book, failed)
          list.push(...more)
        } catch (error) {
          failed(error)
        }
        if (!live) return
      }
      if (incomplete) handleFailure(first, { area: 'search', level: 'error', code: 'search.failed', visible: true })
      setFar({ key, list, incomplete, books, attempt })
    }, PAUSE)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key, books, attempt])
  const active = far.key === key && far.books === books && attempt === far.attempt
  return { list: active ? far.list : NOTHING, incomplete: active && far.incomplete, retry: () => retry((n) => n + 1) }
}

/** 在几本书里找一句话。先给出马上能找到的，再补上没有读进来的章 */
export function useFound(books: readonly Book[], query: string) {
  const near = useMemo(() => findSentences(books, query), [books, query])
  const { list: far, incomplete, retry } = useFar(query.trim(), books, (book, failed) => finder.text(book, query, failed))
  const list = useMemo(() => {
    if (!far.length) return near
    const order = new Map(books.map((b, i) => [b.id, i]))
    const seen = new Set(near.map((f) => `${f.book.id}/${f.id}`))
    return [...near, ...far.filter((f) => !seen.has(`${f.book.id}/${f.id}`))].sort((a, b) => (order.get(a.book.id) ?? 0) - (order.get(b.book.id) ?? 0) || a.index - b.index)
  }, [near, far, books])
  return { list, incomplete, retry }
}
/** 一个词在没有读进来的章里，还出现在哪几句 */
export function useFarPlaces(lang: string, lemma: string | null) {
  const all = useData((s) => s.library.books)
  const books = useMemo(() => all.filter((b) => b.lang.code === lang), [all, lang])
  return useFar(lemma ? `${lang}/${lemma}` : '', books, (book, failed) => finder.word(book, lemma ?? '', failed))
}

export { Incomplete } from './Incomplete.tsx'
