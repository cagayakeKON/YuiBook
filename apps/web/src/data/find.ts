import type { FindPack } from '@yuibook/shared'
import type { ContentStore } from './content/index.ts'
import type { Book } from './library.ts'

/** 找到的一句。那一章可能还没有读进来，所以文字直接带着 */
export interface Found {
  book: Book
  index: number
  id: string
  text: string
  translation: string
}
const hit = (text: string, q: string) => text.toLowerCase().includes(q)
/** 已经读进来的章，和用户改过的句子 */
export function findSentences(books: readonly Book[], query: string): Found[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return books.flatMap((book) => book.sentences.flatMap((s) => (s && (hit(s.text, q) || hit(s.translation, q)) ? [{ book, index: s.index, id: s.id, text: s.text, translation: s.translation }] : [])))
}

/** 找东西用的那一份很小，只保留最近用过的 64 份 */
export function createFinder(files: Pick<ContentStore, 'loadFind'>) {
  const packs = new Map<string, Promise<FindPack | null>>()
  const load = (bookId: string, chapter: string) => {
    const key = `${bookId}/${chapter}`
    const known = packs.get(key)
    if (known) {
      packs.delete(key)
      packs.set(key, known)
      return known
    }
    const found = files.loadFind({ id: bookId }, chapter).catch(() => null)
    packs.set(key, found)
    if (packs.size > 64) {
      const first = packs.keys().next().value
      if (first) packs.delete(first)
    }
    // 还在云端、这次没有拿到的，下次再找
    void found.then((pack) => {
      if (!pack && packs.get(key) === found) packs.delete(key)
    })
    return found
  }
  const waiting = (book: Book) => book.chapters.filter((c) => !c.blocks && c.done && c.count)
  const numberOf = (id: string) => Number(id.slice(id.indexOf('-') + 1)) - 1
  /** 一章里还没有读进来的句子，交给 pick 挑 */
  async function scan(book: Book, pick: (pack: FindPack, n: number) => boolean, failed?: () => void): Promise<Found[]> {
    const found: Found[] = []
    for (const c of waiting(book)) {
      const pack = await load(book.id, c.id)
      if (!pack) {
        failed?.()
        continue
      }
      for (let index = c.from; index < c.from + c.count; index++) {
        const id = book.ids[index]
        if (!id || book.sentences[index]) continue
        const n = numberOf(id)
        if (pick(pack, n)) found.push({ book, index, id, text: pack.texts[n] ?? '', translation: '' })
      }
    }
    return found
  }
  return {
    text(book: Book, query: string, failed?: () => void) {
      const q = query.trim().toLowerCase()
      return q ? scan(book, (p, n) => hit(p.texts[n] ?? '', q), failed) : Promise.resolve([])
    },
    async word(book: Book, lemma: string, failed?: () => void) {
      const seen = new WeakMap<FindPack, Set<number>>()
      return scan(
        book,
        (p, n) => {
          const mine = seen.get(p) ?? new Set(Object.hasOwn(p.words, lemma) ? p.words[lemma] : [])
          seen.set(p, mine)
          return mine.has(n)
        },
        failed,
      )
    },
    /** 重新导入过，旧的不能再用 */
    forget(bookId: string) {
      for (const key of packs.keys()) if (key.startsWith(`${bookId}/`)) packs.delete(key)
    },
  }
}
export type Finder = ReturnType<typeof createFinder>
