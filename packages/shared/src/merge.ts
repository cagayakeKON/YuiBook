import { type Piece, updatePieceTokens } from './content.ts'
import type { CollectionName, FavoriteContext, FavoriteRecord, RecordOf } from './records.ts'
import { preserveStudy } from './result.ts'
import { hasPersonalContent, sourceKey, sourcesOf, withSources } from './sources.ts'

/**
 * 同一条记录在两个地方改了，合成一条。应用、同步、撤销用的是同一份规则。
 * base 是两边分开以前的样子，有了它才知道每一项是谁改的。没有就是两边各自新加的。
 */
export interface Version<R> {
  /** null 是删掉了 */
  record: R | null
  /** 什么时候改的 */
  at: number
}

type Fields = Readonly<Record<string, unknown>>
/** 两边都改了这几项时怎么定。没有写规则的，用后改的 */
interface Rule {
  /** 要一起换的几项。封面和颜色分开选，会拼出谁都没选过的样子 */
  fields: readonly string[]
  both?: (old: Fields, late: Fields, base: Fields) => Fields
}

/** 内容一样。没有这一项和 undefined 算一样，先后顺序不管 */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same((a as Fields)[k], (b as Fields)[k]))
}
/** 除了时间都一样，就是没有改过 */
export const sameContent = (a: object | null, b: object | null): boolean => same(a && { ...a, updatedAt: 0 }, b && { ...b, updatedAt: 0 })

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x) => typeof x === 'string') : [])
/** 两边加的都加上，两边去掉的都去掉 */
function bothLists(old: unknown, late: unknown, base: unknown): string[] {
  const [a, b, was] = [texts(old), texts(late), texts(base)]
  const gone = new Set(was.filter((x) => !a.includes(x) || !b.includes(x)))
  return [...new Set([...b, ...a])].filter((x) => !gone.has(x))
}
const number = (value: unknown, none: number): number => (typeof value === 'number' ? value : none)
const largest = (field: string): Rule => ({ fields: [field], both: (a, b) => ({ [field]: Math.max(number(a[field], 0), number(b[field], 0)) }) })
const smallest = (field: string): Rule => ({ fields: [field], both: (a, b) => ({ [field]: Math.min(number(a[field], Number.MAX_SAFE_INTEGER), number(b[field], Number.MAX_SAFE_INTEGER)) }) })

const rules: Partial<Record<CollectionName, readonly Rule[]>> = {
  books: [{ fields: ['cover', 'look'] }],
  progress: [
    // 只是打开过，不算读过。所以看位置是什么时候变的，不看记录是什么时候改的
    { fields: ['sentenceId', 'readAt', 'on', 'anchorText'], both: (a, b) => (number(a.readAt, 0) > number(b.readAt, 0) ? a : b) },
    largest('openedAt'),
  ],
  bookmarks: [smallest('createdAt')],
  favorites: [{ fields: ['tags'], both: (a, b, base) => ({ tags: bothLists(a.tags, b.tags, base.tags) }) }, { fields: ['explainLang', 'source', 'sentence', 'meaning', 'detail', 'result', 'own', 'manual', 'otherSources'], both: mergeSources }, smallest('createdAt'), largest('notedAt')],
  notes: [
    {
      // 两边写的不一样，两份都留着，让用户选
      fields: ['text', 'others', 'otherAuthors', 'by', 'appId'],
      both(a, b, base) {
        const others = [...new Set([...bothLists(a.others, b.others, base.others), ...texts([a.text])])].filter((t) => t && t !== b.text)
        const versions = [a, b] as Partial<RecordOf['notes']>[]
        const otherAuthors = others.flatMap((text) => {
          const matches = versions.flatMap((v) => (v.text === text ? [v] : v.others?.includes(text) ? [v.otherAuthors?.find((o) => o.text === text)] : []))
          const author = matches[0]
          if (!author?.by || matches.some((m) => m?.by !== author.by || m?.appId !== author.appId)) return []
          return [{ text, by: author.by, appId: author.appId }]
        })
        // 两边写下同样文字但一边为人工编辑时，继续按用户笔记保护。
        const user = a.text === b.text && (!a.by || !b.by)
        return { text: b.text, by: user ? undefined : b.by, appId: user ? undefined : b.appId, others: others.length ? others : undefined, otherAuthors: otherAuthors.length ? otherAuthors : undefined }
      },
    },
  ],
  // 撤销后 updatedAt 会变。用查询时间选整份结果，避免把一边的摘要配到另一边的语言和快照上。
  lookups: [
    {
      fields: ['lookedAt', 'updatedAt', 'query', 'lang', 'meaning', 'explainLang', 'ref', 'snapshot'],
      both: (a, b) => (number(a.lookedAt, number(a.updatedAt, 0)) > number(b.lookedAt, number(b.updatedAt, 0)) ? a : b),
    },
  ],
  edits: [{ fields: ['covers', 'pieces'], both: bothEdits }],
  words: [largest('count')],
  // 一边换了主题，一边换了声音，两样都留
  settings: [{ fields: ['values'], both: (a, b, base) => ({ values: pick([], base.values as Fields, a.values as Fields, b.values as Fields) }) }],
}

/** 只在原文、分段、分词位置都相同时合并。拆合冲突仍以最后一次为准。 */
function bothEdits(a: Fields, b: Fields, base: Fields): Fields {
  const old = a.pieces as Piece[]
  const late = b.pieces as Piece[]
  const was = base.pieces as Piece[] | undefined
  if (!same(a.covers, b.covers) || old.length !== late.length) return b
  const matches = (p: Piece, q: Piece | undefined): q is Piece => !!q && p.id === q.id && p.text === q.text && p.words.length === q.words.length && p.words.every((w, n) => same(w.at, q.words[n]?.at))
  if (!late.every((p, i) => matches(p, old[i]))) return b
  const pieces = late.map((p, i) => {
    const earlier = old[i] as Piece
    const previous = was?.[i]
    const before = matches(p, previous) ? previous : undefined
    // 两边第一次各自写了一种语言时，旧格式里的中文空值是不曾写过。
    const fields = pick([], before ?? { translation: '', structure: '', grammar: [] }, earlier, p)
    const words = p.words.map((w, n) => {
      const original = before?.words[n]
      const old = earlier.words[n]
      const word = { ...pick([], original ?? { meaning: '', note: '' }, old, w) }
      const overrides = pick([], original?.overrides, old?.overrides, w.overrides)
      // 两边首次手改或依据不同分词时，另一端随译文带来的快照不能覆盖主动修正。
      for (const field of ['lemma', 'pos', 'reading', 'lemmaReading'] as const) {
        if (!overrides[field] || old?.overrides?.[field] === w.overrides?.[field]) continue
        const value = w.overrides?.[field] ? w[field] : old?.[field]
        if (value === undefined) delete word[field]
        else word[field] = value
      }
      if (Object.keys(overrides).length) word.overrides = overrides
      else delete word.overrides
      return word
    })
    const byNative = { ...pick([], before?.byNative, earlier.byNative, p.byNative) }
    // 同一种语言里也要分开合并。清掉过期的拼接解释不能把另一端手写的译文一起抹掉。
    for (const native of Object.keys(byNative)) {
      const a = earlier.byNative?.[native]
      const b = p.byNative?.[native]
      if (a && b) byNative[native] = pick([], before?.byNative?.[native], a, b)
    }
    const { byNative: _, ...rest } = fields
    const merged = { ...rest, words, ...(Object.keys(byNative).length ? { byNative } : {}) } as Piece
    return updatePieceTokens(merged, earlier.tokenHash === p.tokenHash ? p.tokenHash : undefined)
  })
  return { covers: b.covers, pieces }
}

/** 出处独立合并。基线里有、某端移除的出处不因另一端添加新出处而回来。 */
function mergeSources(a: Fields, b: Fields, base: Fields): Fields {
  if (!a.source || !b.source) return b
  const contexts = (f: Fields) => new Map((f.source ? sourcesOf(f as FavoriteRecord) : []).map((c) => [sourceKey(c), c]))
  const early = contexts(a),
    late = contexts(b),
    before = contexts(base)
  const out: FavoriteContext[] = []
  for (const key of new Set([...late.keys(), ...early.keys()])) {
    const x = early.get(key),
      y = late.get(key),
      z = before.get(key)
    if (x && y) {
      const merged = pick([{ fields: ['own'], both: (u, v, w) => ({ own: pick([], w.own as Fields, u.own as Fields, v.own as Fields) }) }], z, x, y) as FavoriteContext
      if (x.manual && !y.manual && !z?.manual) Object.assign(merged, { manual: true, meaning: x.meaning, detail: x.detail, result: x.result })
      if (merged.result && !merged.manual) merged.result = preserveStudy(preserveStudy(merged.result, y.result), x.result)
      out.push(merged)
    } else if (!z) out.push((x ?? y) as FavoriteContext)
  }
  // 两台设备各自取消了不同的倒数第二处，不能绕过最后一处的确认。
  return out.length ? withSources(b as FavoriteRecord, out) : b
}

/** 一项一项地看：只有一边改过的，用改过的；两边都改了，按规则 */
function pick(special: readonly Rule[], base: Fields | null | undefined, old: Fields = {}, late: Fields = {}): Fields {
  const was = base ?? {}
  const named = new Set(special.flatMap((r) => r.fields))
  const others = [...new Set([...Object.keys(old), ...Object.keys(late)])].filter((k) => !named.has(k)).map((k): Rule => ({ fields: [k] }))
  const out: Record<string, unknown> = {}
  for (const { fields, both } of [...others, ...special]) {
    const [a, b, z] = [old, late, was].map((side) => Object.fromEntries(fields.map((f) => [f, side[f]]))) as [Fields, Fields, Fields]
    const chosen = same(b, z) ? a : same(a, z) || same(a, b) ? b : both ? both(a, b, z) : b
    for (const f of fields) if (chosen[f] !== undefined) out[f] = chosen[f]
  }
  return out
}

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, v]) => [k, sorted(v)]),
        )
      : value
/** 时间一样时也要有先后，不然两台设备各选各的，永远合不拢 */
const isLater = (a: Version<object>, b: Version<object>): boolean => {
  if (a.at !== b.at) return a.at > b.at
  if (!a.record || !b.record) return !!a.record
  return JSON.stringify(sorted(a.record)) > JSON.stringify(sorted(b.record))
}
const isAI = (v: Version<object>): boolean => !!(v.record as { by?: unknown } | null)?.by

/** 一边删了、一边改了，要不要因为写过笔记把它留下。时间是 0 的是自带的示例，不是用户写的 */
const written = (collection: CollectionName, base: Fields | null, { record, at }: Version<object>): boolean => at > 0 && (collection === 'notes' || (collection === 'favorites' && !same((record as Fields).notedAt, base?.notedAt)))

export function merge<K extends CollectionName>(collection: K, base: Version<RecordOf[K]> | null, a: Version<RecordOf[K]>, b: Version<RecordOf[K]>): Version<RecordOf[K]> {
  const [old, late] = isLater(a, b) ? [b, a] : [a, b]
  const was = base?.record ?? null
  if (!old.record && !late.record) return late
  if (!old.record || !late.record) {
    const [kept, gone] = old.record ? [old, late] : [late, old]
    // 只有一边动过：没动过的那边不算
    if (base && !was) return kept
    if (was && sameContent(kept.record, was)) return gone
    if (collection === 'favorites' && was && kept.record) {
      const f = kept.record as FavoriteRecord,
        prev = was as FavoriteRecord
      if (f.source && prev.source) {
        const before = new Set(sourcesOf(prev).map(sourceKey))
        const added = sourcesOf(f).filter((s) => !before.has(sourceKey(s)))
        if (added.length) return { ...kept, record: withSources(f, added) as RecordOf[K] }
        if (hasPersonalContent(f) && (!same(f.tags, prev.tags) || !same(f.own, prev.own) || f.manual !== prev.manual)) return kept
      }
    }
    return written(collection, was, kept) ? kept : late
  }
  // 各自新加了同一条：用户写的不让 AI 写的盖掉
  const mine = !was && isAI(late) && !isAI(old)
  const [first, last] = mine ? [late, old] : [old, late]
  const { by, ...record } = pick(rules[collection] ?? [], was, first.record as Fields, last.record as Fields)
  // 用户自己也加过的，就不算 AI 存的
  const author = by !== undefined && (was || (isAI(old) && isAI(late))) ? { by } : {}
  return { record: { ...record, ...author, updatedAt: late.at } as unknown as RecordOf[K], at: late.at }
}

type Clashing = Pick<{ [K in CollectionName]: ReadonlyMap<string, RecordOf[K]> }, 'tags' | 'favorites' | 'edits'>
/**
 * 每一条单独看都没有错，放在一起就不对的：两台设备各建了一个同名的标签；
 * 一边把两句合并了，一边改了其中一句。每台设备算出来的都一样。
 */
export function clashes({ tags, favorites, edits }: Clashing): { drop: { tags: string[]; edits: string[] }; favorites: RecordOf['favorites'][] } {
  const byName = new Map<string, string>()
  const into = new Map<string, string>()
  for (const t of [...tags.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const first = byName.get(t.name.trim())
    if (first) into.set(t.id, first)
    else byName.set(t.name.trim(), t.id)
  }
  const covered = new Set<string>()
  const lost: string[] = []
  // 从最后改的开始放，碰到已经盖住的就不要了
  for (const e of [...edits.values()].sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))) {
    const places = [e.sentenceId, ...e.covers].map((s) => `${e.bookId}/${s}`)
    if (places.some((p) => covered.has(p))) lost.push(e.id)
    else for (const p of places) covered.add(p)
  }
  return {
    drop: { tags: [...into.keys()], edits: lost },
    favorites: [...favorites.values()].filter((f) => f.tags.some((t) => into.has(t))).map((f) => ({ ...f, tags: [...new Set(f.tags.map((t) => into.get(t) ?? t))] })),
  }
}
