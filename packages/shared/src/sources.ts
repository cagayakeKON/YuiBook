import type { FavoriteContext, FavoriteRecord } from './records.ts'

type Ref = Pick<FavoriteContext, 'source' | 'explainLang'> & { sentence?: { text: string } | null }
export function sourceKey(c: Ref): string {
  const s = c.source
  const id = s.from === 'book' ? [s.bookId, s.sentenceId, s.slot, c.sentence?.text] : s.from === 'lookup' ? [s.image, s.parent, s.index, s.slot] : []
  return JSON.stringify([s.from, c.explainLang ?? 'zh-Hans', ...id])
}

export function contextOf({ source, explainLang, meaning, detail, result, sentence, own, manual }: FavoriteContext): FavoriteContext {
  return { source, ...(explainLang !== undefined && { explainLang }), meaning, detail, result, sentence, own, ...(manual !== undefined && { manual }) }
}
export const sourcesOf = (f: FavoriteRecord): FavoriteContext[] => [contextOf(f), ...(f.otherSources ?? [])]
export const hasSource = (f: FavoriteRecord, source: Ref) => {
  const key = sourceKey(source)
  return sourceKey(f) === key || !!f.otherSources?.some((s) => sourceKey(s) === key)
}
export const fromBook = (f: FavoriteRecord, id: string) => (f.source.from === 'book' && f.source.bookId === id) || !!f.otherSources?.some(({ source: s }) => s.from === 'book' && s.bookId === id)
export function withSources(f: FavoriteRecord, list: FavoriteContext[]): FavoriteRecord {
  const [main, ...rest] = list
  if (!main) throw new Error('favorite.source')
  const { otherSources: _, manual: __, explainLang: ___, ...head } = f
  return { ...head, ...contextOf(main), ...(rest.length && { otherSources: rest }) }
}
export function atSource(f: FavoriteRecord, key: string) {
  const list = sourcesOf(f)
  const at = list.findIndex((s) => sourceKey(s) === key)
  if (at <= 0) return f
  list.unshift(...list.splice(at, 1))
  return withSources(f, list)
}
export function hasPersonalContent(f: FavoriteRecord) {
  return !!f.tags.length || sourcesOf(f).some((s) => s.manual || s.own.meaning !== undefined || s.own.reading !== undefined || s.source.from === 'own')
}
export function imageFiles(f: FavoriteRecord) {
  return sourcesOf(f).flatMap(({ source: s, result }) => (s.from === 'lookup' && s.image) || result?.image || result?.origin?.image || [])
}
