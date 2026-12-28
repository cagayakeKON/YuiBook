import { useEffect } from 'react'
import { useStore } from 'zustand'
import { type Book, getData, run, saveVolumeGuess } from '../../data/index.ts'
import { ask, identifyVolumes } from '../../engine/explain/index.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { handleFailure } from '../../errors.ts'

const pending = new Set<string>()
const failed = new Map<string, number>()
async function recognize(books: Book[]) {
  const wanted = books.filter(({ id, title }) => {
    const current = getData().library.book(id)
    return current?.title === title && !current.record.sample && !current.record.volume && current.record.volumeGuess?.title !== title && title.trim() && title.length <= 256 && !pending.has(title) && (failed.get(title) ?? 0) <= Date.now()
  })
  const titles = [...new Set(wanted.map((b) => b.title))]
  if (!titles.length) return
  for (const title of titles) pending.add(title)
  try {
    const values = await identifyVolumes(titles, ask)
    for (const book of wanted) {
      const value = values[titles.indexOf(book.title)]
      if (value !== undefined) run(saveVolumeGuess({ bookId: book.id, title: book.title, value }))
    }
    for (const title of titles) failed.delete(title)
  } catch (error) {
    for (const title of titles) failed.set(title, Date.now() + 300_000)
    handleFailure(error, { area: 'explain', code: 'ai.optional', level: 'warning', recovering: true })
  } finally {
    for (const title of titles) pending.delete(title)
  }
}

export function useBookVolumes(others: Book[], recent: Book[], limit: number, enabled: boolean) {
  const ready = useStore(openrouter.connection, keyStatus) === 'ready'
  useEffect(() => {
    if (!enabled || !ready) return
    const books = [...new Set([...others.slice(0, limit), ...recent.slice(0, 4)])]
    const timer = setTimeout(() => void recognize(books), 400)
    return () => clearTimeout(timer)
  }, [others, recent, limit, enabled, ready])
}
