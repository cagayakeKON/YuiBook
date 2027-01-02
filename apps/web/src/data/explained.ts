import { type Explained, isFunctionWord, type Piece, type Recut, type TextSentence, type TextWord, updatePieceTokens, type Word, type WordFix } from '@yuibook/shared'

/**
 * 一句解释得怎样了：
 * yes 都有了（没有字的句子也算）；part 有译文，还缺几个词；refused 对方不肯回答；no 还没有问过，或者原文改过了。
 */
export type HowExplained = 'yes' | 'part' | 'refused' | 'no'

/** 有字，不只是标点 */
export const hasLetters = (text: string): boolean => /[\p{L}\p{N}]/u.test(text)
const inside = (a: readonly [number, number], b: readonly [number, number]) => b[0] <= a[0] && a[1] <= b[1]
/** 这个词在哪个词组里 */
export const phraseOf = (s: Pick<Piece, 'phrases'>, w: Pick<Word, 'at'>) => s.phrases?.find((p) => inside(w.at, p.at))
/** 要有意思、现在没有的词 */
export const unexplainedWords = (s: Pick<Piece, 'text' | 'words' | 'phrases'>): Word[] => s.words.filter((w) => !w.meaning && !isFunctionWord(w) && hasLetters(s.text.slice(...w.at)) && !phraseOf(s, w))

/** 新旧边界交错时，只有包含手改读音、原形等的那组词沿用原来的切法。 */
export function boundaries<T extends TextWord>(old: Word[], fresh: T[]): (T | Word)[] {
  if (!old.some((w) => w.overrides)) return fresh
  const ranges = new Set(fresh.map((w) => w.at.join()))
  const fixed = new Set<T | Word>(old.filter((w) => w.overrides && !ranges.has(w.at.join())))
  if (!fixed.size) return fresh
  const previous = new Set<T | Word>(old)
  const all = [...old, ...fresh].sort((a, b) => a.at[0] - b.at[0])
  const words: (T | Word)[] = []
  for (let i = 0; i < all.length; ) {
    const start = i
    let end = all[i]?.at[1] ?? 0
    i++
    while (i < all.length && (all[i]?.at[0] ?? end) < end) {
      end = Math.max(end, all[i]?.at[1] ?? end)
      i++
    }
    const group = all.slice(start, i)
    const keep = group.some((w) => fixed.has(w))
    words.push(...group.filter((w) => previous.has(w) === keep))
  }
  return words
}

/** 先到的同步手改可能仍基于另一份正文。相同版本只合成一次，不在解释回填时重新计算。 */
const refreshed = new WeakMap<Piece, Piece>()
export function pieceInOutline(p: Piece, version: string | undefined): Piece | undefined {
  if (!p.sourceTokenHash || !version || version.endsWith(`/${p.sourceTokenHash}`)) return p
  const cached = refreshed.get(p)
  return cached && version.endsWith(`/${cached.sourceTokenHash}`) ? cached : undefined
}

export function currentPiece(p: Piece, source: TextSentence): Piece {
  if (!p.sourceTokenHash || p.sourceTokenHash === source.tokenHash || p.text !== source.text) return p
  const cached = refreshed.get(p)
  if (cached?.sourceTokenHash === source.tokenHash) return cached
  const old = new Map(p.words.map((w) => [w.at.join(), w]))
  const words = boundaries(p.words, source.words).map((w): Word => {
    const previous = old.get(w.at.join())
    const word: Word = { ...w, meaning: previous?.meaning ?? '', note: previous?.note ?? '' }
    if (!previous?.overrides) return word
    const { overrides } = previous
    word.overrides = overrides
    if (overrides.lemma) word.lemma = previous.lemma
    if (overrides.pos) word.pos = previous.pos
    for (const field of ['reading', 'lemmaReading'] as const) {
      if (!overrides[field]) continue
      if (previous[field] === undefined) delete word[field]
      else word[field] = previous[field]
    }
    return word
  })
  const at = new Set(words.map((w) => w.at.join()))
  // 原来写给整个词的意思和注释，现在可能横跨几个词。按原文范围留作词组。
  const moved = (list: Explained['words']) => list.filter((w) => !at.has(w.at.join()) && (w.meaning || w.note)).map(({ at, meaning, note }) => ({ at, meaning, ...(note && { note }) }))
  const extra = moved(p.words)
  const byNative = p.byNative && Object.fromEntries(Object.entries(p.byNative).map(([key, own]) => [key, { ...own, words: own.words.filter((w) => at.has(w.at.join())), phrases: [...own.phrases, ...moved(own.words)] }]))
  const updated = updatePieceTokens({ ...p, sourceTokenHash: source.tokenHash, words, ...(extra.length && { phrases: [...(p.phrases ?? []), ...extra] }), ...(byNative && { byNative }) }, words.some((w) => w.overrides) ? undefined : source.tokenHash)
  refreshed.set(p, updated)
  return updated
}

/** 旧记录的译文、词义、结构、语法和合句解释一直是中文。展示和查词只拿当前母语这一份。 */
export function pieceFor({ byNative, joined, ...piece }: Piece, native: string): Piece {
  if (native === 'zh-Hans') return joined?.tokenHash === piece.tokenHash ? { ...piece, joined } : piece
  const own = byNative?.[native]
  const meanings = new Map(own?.words.map((w) => [w.at.join(), w]))
  const words = piece.words.map((word) => {
    const found = meanings.get(word.at.join())
    return { ...word, meaning: found?.meaning ?? '', note: found?.note ?? '' }
  })
  const { phrases: _phrases, ...shared } = piece
  return { ...shared, translation: own?.translation ?? '', ...(own?.syntax && { syntax: own.syntax }), structure: own?.structure ?? '', grammar: own?.grammar ?? [], words, ...(own?.phrases.length && { phrases: own.phrases }), ...(own?.joined?.tokenHash === piece.tokenHash && { joined: own.joined }) }
}

/** 一起修改各语言共用的原文、分词和读音。只把其他语言的解释另存，空白不占一份。 */
export function editLanguages(sources: Piece[], active: string, make: (native: string) => Piece): Piece {
  const result = make('zh-Hans')
  const first = sources[0]
  const intact = first?.text === result.text && first.words.length === result.words.length && first.words.every((w, i) => w.at.join() === result.words[i]?.at.join())
  const byNative: NonNullable<Piece['byNative']> = {}
  for (const native of new Set([active, ...sources.flatMap((s) => Object.keys(s.byNative ?? {}))])) {
    if (native === 'zh-Hans') continue
    const previous = first?.byNative?.[native]
    if (intact && previous && native !== active) {
      byNative[native] = previous
      continue
    }
    const { translation, structure, syntax, grammar, words, phrases = [], joined } = make(native)
    const known = new Map(intact ? previous?.words.map((w) => [w.at.join(), w]) : [])
    const meanings = words.flatMap(({ at, meaning, note }) => {
      if (!meaning && !note) return []
      const { note: _, ...old } = known.get(at.join()) ?? {}
      return [{ ...old, at, meaning, ...(note && { note }) }]
    })
    const { joined: _, ...before } = previous ?? {}
    if (translation || structure || grammar.length || meanings.length || phrases.length || joined) {
      byNative[native] = { ...before, translation, structure, ...(syntax && { syntax }), grammar, words: meanings, phrases, ...(joined && { joined }) }
    }
  }
  const combined = Object.keys(byNative).length ? { ...result, byNative } : result
  if (sources.length > 1) return combined
  if (first?.text !== result.text || first.id !== result.id) delete combined.sourceTokenHash
  return updatePieceTokens(combined)
}

/** 填好解释的一句 */
export interface Filled extends Piece {
  /** AI 指出认错的词 */
  fixes?: WordFix[]
  /** AI 重新切过的几段 */
  recuts?: Recut[]
  /** 填进解释以前的词：分词原来的结果，只带着用户自己写的。有解释的才有，重新解释时送去的是它 */
  cut?: Word[]
}
/**
 * 换成 AI 指出的原形。只改怎么显示和收藏什么，书里的字、分词的位置、朗读都不动。
 * 变形是照错的原形算的，不再写。
 */
function corrected(w: Word, text: string, { lemma, reading, pos }: WordFix): Word {
  const written = text.slice(...w.at)
  const { type, form, lemmaReading: _, ...rest } = w
  if (!lemma) return { ...rest, lemma: written, pos: 'X' }
  const said = reading ? { lemmaReading: reading, ...(written === lemma && !w.dictionaryReading && { reading }) } : {}
  // 原形没有错，只是读音错了：辛い 是 つらい，不是 からい
  if (lemma === w.lemma) return { ...w, ...said }
  return { ...rest, lemma, pos, ...said }
}
/** 切错了的一段换成 AI 切的。位置没变的词照旧。换掉的词里有用户写过的，或者和现在的词对不齐，整段都不换 */
function recutWords(words: Word[], recuts: readonly Recut[], mine: (w: Word) => boolean): Word[] {
  return recuts.reduce((list, { at, words: cut }) => {
    const touched = list.filter((w) => w.at[0] < at[1] && w.at[1] > at[0])
    const [first, last] = [touched[0], touched.at(-1)]
    const ranges = new Set(cut.map((w) => w.at.join()))
    if (!first || first.at[0] !== at[0] || last?.at[1] !== at[1] || touched.some((w) => !ranges.has(w.at.join()) && (mine(w) || w.meaning || w.note))) return list
    const old = new Map(touched.map((w) => [w.at.join(), w]))
    const n = list.indexOf(first)
    return [...list.slice(0, n), ...cut.map((w): Word => old.get(w.at.join()) ?? { ...w, note: '' }), ...list.slice(n + touched.length)]
  }, words)
}
/** 现在显示的词，是不是和分词原来的切法不一样 */
export const recutIn = ({ words, cut, recuts }: Pick<Filled, 'words' | 'cut' | 'recuts'>): boolean => !!recuts?.length && !!cut && (cut.length !== words.length || cut.some((w, i) => w.at.join() !== words[i]?.at.join()))
/** 把解释填进空着的地方。用户自己写的不动。source 是书里原来的那一句，用来看哪些词用户改过。recut 是用不用 AI 重新切的词，不用的也留着，打开设置就能用 */
export function fill(piece: Piece, by: Explained, source?: Pick<TextSentence, 'words'>, recut = false): Filled {
  const at = new Map(by.words.map((w) => [w.at.join(), w]))
  const before = new Map(source?.words.map((w) => [w.at.join(), w]))
  const mine = (w: Word) => {
    if (w.overrides) return true
    const old = before.get(w.at.join())
    return !!old && (old.reading !== w.reading || old.lemma !== w.lemma || old.lemmaReading !== w.lemmaReading || old.pos !== w.pos)
  }
  const fixes = new Map(by.fixes?.map((f) => [f.at.join(), f]))
  const right = (w: Word): Word => {
    const fix = fixes.get(w.at.join())
    return fix && !mine(w) ? corrected(w, piece.text, fix) : w
  }
  return {
    cut: piece.words,
    ...(by.fixes?.length && { fixes: by.fixes }),
    ...(by.recuts?.length && { recuts: by.recuts }),
    ...piece,
    translation: piece.translation || by.translation,
    structure: piece.structure || by.structure,
    syntax: piece.syntax ?? by.syntax,
    grammar: piece.grammar.length ? piece.grammar : by.grammar,
    phrases: piece.phrases?.length ? piece.phrases : by.phrases,
    words: recutWords(piece.words, (recut && by.recuts) || [], mine).map((old) => {
      const w = right(old)
      const found = w.meaning ? undefined : at.get(w.at.join())
      return found ? { ...w, meaning: found.meaning, note: w.note || (found.note ?? '') } : w
    }),
  }
}
/** 填好以后看还缺不缺。asked 是问过了没有 */
export function howExplained(piece: Piece, asked: 'done' | 'refused' | null): HowExplained {
  if (!hasLetters(piece.text)) return 'yes'
  const whole = !!piece.translation && unexplainedWords(piece).length === 0
  if (whole) return 'yes'
  if (asked === 'refused') return 'refused'
  return asked && piece.translation ? 'part' : 'no'
}
/** 把现在看到的解释整个带走，不管是谁写的。没有译文的不算 */
export const carried = ({ translation, structure, syntax, words, phrases = [], grammar, fixes, recuts }: Filled): Explained | undefined =>
  translation ? { translation, structure, ...(syntax && { syntax }), phrases, grammar, ...(fixes && { fixes }), ...(recuts && { recuts }), words: words.flatMap(({ at, meaning, note }) => (meaning ? [{ at, meaning, ...(note ? { note } : {}) }] : [])) } : undefined
