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

/** 查询首页只查阅读进度以内的句子。不为联想加载正文或生成解释。 */
export function readPassages(book: Book, through: number, query: string): Found[] {
  const q = query.trim().toLowerCase()
  if (!q || through < 0) return []
  const found: Found[] = []
  for (let index = 0; index <= through && index < book.sentences.length; index++) {
    const s = book.sentences[index]
    if (!s) continue
    if (hit(s.text, q) || hit(s.translation, q) || s.words.some((w) => hit(w.lemma, q) || hit(w.reading ?? '', q) || hit(w.lemmaReading ?? '', q) || hit(w.meaning, q))) {
      found.push({ book, index, id: s.id, text: s.text, translation: s.translation })
    }
  }
  return found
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
    const found = Promise.resolve().then(() => files.loadFind({ id: bookId }, chapter))
    packs.set(key, found)
    if (packs.size > 64) {
      const first = packs.keys().next().value
      if (first) packs.delete(first)
    }
    return found
  }
  const waiting = (book: Book) => book.chapters.filter((c) => !c.blocks && c.done && c.count)
  const numberOf = (id: string) => Number(id.slice(id.indexOf('-') + 1)) - 1
  /** 一章里还没有读进来的句子，交给 pick 挑 */
  async function scan(book: Book, pick: (pack: FindPack, n: number) => boolean, failed?: (error?: unknown) => void, through = Infinity): Promise<Found[]> {
    const found: Found[] = []
    for (const c of waiting(book)) {
      if (c.from > through) continue
      const request = load(book.id, c.id)
      let pack: FindPack | null
      let error: unknown
      try {
        pack = await request
      } catch (cause) {
        pack = null
        error = cause
      }
      if (!pack) {
        // 下次只重读失败的章；同一次查找的错误交给结果页汇总。
        const key = `${book.id}/${c.id}`
        if (packs.get(key) === request) packs.delete(key)
        failed?.(error)
        continue
      }
      for (let index = c.from; index <= through && index < c.from + c.count; index++) {
        const id = book.ids[index]
        if (!id || book.sentences[index]) continue
        const n = numberOf(id)
        if (pick(pack, n)) found.push({ book, index, id, text: pack.texts[n] ?? '', translation: '' })
      }
    }
    return found
  }
  return {
    async read(book: Book, through: number, query: string, failed?: (error?: unknown) => void) {
      const q = query.trim().toLowerCase()
      if (!q || through < 0) return []
      const seen = new WeakMap<FindPack, Set<number>>()
      return scan(
        book,
        (p, n) => {
          if (hit(p.texts[n] ?? '', q)) return true
          if (!Object.hasOwn(p.words, q)) return false
          const positions = seen.get(p) ?? new Set(p.words[q])
          seen.set(p, positions)
          return positions.has(n)
        },
        failed,
        through,
      )
    },
    text(book: Book, query: string, failed?: (error?: unknown) => void) {
      const q = query.trim().toLowerCase()
      return q ? scan(book, (p, n) => hit(p.texts[n] ?? '', q), failed) : Promise.resolve([])
    },
    async word(book: Book, lemma: string, failed?: (error?: unknown) => void) {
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
