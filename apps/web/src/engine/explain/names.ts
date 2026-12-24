import { type NamePack, namePack, type TextPack } from '@yuibook/shared'
import { type Book, contentStore } from '../../data/index.ts'
import { readPaid, explanationWrites as writes } from '../save.ts'
import type { Ask } from './ask.ts'
import { type Name, namesPrompt } from './prompt.ts'
import { readNames } from './read.ts'

/** 出现这么多次才值得问 */
const TIMES = 3
/** 一次最多问几个。再多的，出现得少的不问 */
const MOST = 120
const EXAMPLES = 2

interface Found {
  text: string
  reading: string
  examples: string[]
}
/** 在本机数出常出现的人名地名，多的在前 */
export function countNames(packs: readonly Pick<TextPack, 'sentences'>[]): Found[] {
  const all = new Map<string, Found & { count: number }>()
  for (const { sentences } of packs)
    for (const s of sentences)
      for (const w of s.words) {
        if (w.pos !== 'PROPN') continue
        const text = s.text.slice(...w.at)
        const it = all.get(text) ?? { text, reading: w.reading && w.reading !== text ? w.reading : '', examples: [], count: 0 }
        it.count++
        // 同一句里出现两次，只要一次
        if (it.examples.length < EXAMPLES && !it.examples.includes(s.text)) it.examples.push(s.text)
        all.set(text, it)
      }
  return [...all.values()]
    .filter((x) => x.count >= TIMES)
    .sort((a, b) => b.count - a.count)
    .slice(0, MOST)
    .map(({ text, reading, examples }) => ({ text, reading, examples }))
}

const pathOf = (bookId: string, native: string) => `books/${bookId}/names.${native}.json`
type Files = Pick<typeof contentStore, 'read' | 'put' | 'loadText'>
export function createNames(ask: Ask, files: Files = contentStore) {
  const known = new Map<string, Promise<NamePack | null>>()
  const load = (book: Book): Promise<NamePack | null> => {
    const path = pathOf(book.id, book.record.explainLang)
    const old = known.get(path)
    if (old) return old
    const it = readPaid(async () => {
      const value = await files.read(path)
      return value == null ? null : namePack.parse(value)
    }).catch((error) => {
      known.delete(path)
      throw error
    })
    known.set(path, it)
    return it
  }
  return {
    /** 这几句里出现的人名怎么翻。还没有问过就是空的，不等 */
    async of(book: Book, text: string): Promise<Name[]> {
      return (await load(book))?.names.filter((n) => text.includes(n.text)) ?? []
    },
    /** 准备第一章以前问一次。书又多做好了几章，就只补问新出现的。返回花了多少 */
    async prepare(book: Book, running?: () => boolean): Promise<number> {
      const path = pathOf(book.id, book.record.explainLang)
      writes.check(path)
      const old = await load(book)
      const ready = book.chapters.filter((c) => c.done).map((c) => c.id)
      if (old && old.chapters >= ready.length) return 0
      const have = new Set(old?.names.map((n) => n.text))
      const wanted = countNames(await files.loadText({ id: book.id, sample: book.record.sample }, ready)).filter((n) => !have.has(n.text))
      const names = old?.names ?? []
      let cost = 0
      if (wanted.length) {
        const answer = await ask(namesPrompt({ lang: book.lang.code, native: book.record.explainLang, title: book.title, author: book.author, names: wanted }), { pace: 'fast', bookId: book.id, about: wanted.length * 20, running })
        cost = answer.cost
        names.push(...readNames(answer.text, wanted))
      }
      const pack: NamePack = { version: 1, chapters: ready.length, names }
      known.set(path, Promise.resolve(pack))
      if (wanted.length) await writes.save(path, () => files.put(path, pack))
      else await files.put(path, pack)
      return cost
    },
  }
}
export type Names = ReturnType<typeof createNames>
