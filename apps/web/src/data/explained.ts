import { type Explained, isFunctionWord, type Piece, type TextSentence, updatePieceTokens, type Word, type WordFix } from '@yuibook/shared'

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

/** 旧记录的译文、词义、结构、语法和合句解释一直是中文。展示和查词只拿当前母语这一份。 */
export function pieceFor({ byNative, ...piece }: Piece, native: string): Piece {
  if (native === 'zh-Hans') return piece
  const own = byNative?.[native]
  const meanings = new Map(own?.words.map((w) => [w.at.join(), w]))
  const words = piece.words.map((word) => {
    const found = meanings.get(word.at.join())
    return { ...word, meaning: found?.meaning ?? '', note: found?.note ?? '' }
  })
  const { joined: _, phrases: _phrases, ...shared } = piece
  return { ...shared, translation: own?.translation ?? '', ...(own?.syntax && { syntax: own.syntax }), structure: own?.structure ?? '', grammar: own?.grammar ?? [], words, ...(own?.phrases.length && { phrases: own.phrases }), ...(own?.joined && { joined: own.joined }) }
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
  return updatePieceTokens(Object.keys(byNative).length ? { ...result, byNative } : result, sources.length > 1)
}

/** 填好解释的一句 */
export interface Filled extends Piece {
  /** AI 指出认错的词 */
  fixes?: WordFix[]
  /** 分词原来的结果。AI 换过原形时才有，重新解释时送去的是它 */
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
/** 把解释填进空着的地方。用户自己写的不动。source 是书里原来的那一句，用来看哪些词用户改过 */
export function fill(piece: Piece, by: Explained, source?: Pick<TextSentence, 'words'>): Filled {
  const at = new Map(by.words.map((w) => [w.at.join(), w]))
  const before = new Map(source?.words.map((w) => [w.at.join(), w]))
  const mine = (w: Word) => {
    const old = before.get(w.at.join())
    return !!old && (old.reading !== w.reading || old.lemma !== w.lemma || old.lemmaReading !== w.lemmaReading || old.pos !== w.pos)
  }
  const fixes = new Map(by.fixes?.map((f) => [f.at.join(), f]))
  const right = (w: Word): Word => {
    const fix = fixes.get(w.at.join())
    return fix && !mine(w) ? corrected(w, piece.text, fix) : w
  }
  return {
    ...(by.fixes?.length && { fixes: by.fixes, cut: piece.words }),
    ...piece,
    translation: piece.translation || by.translation,
    structure: piece.structure || by.structure,
    syntax: piece.syntax ?? by.syntax,
    grammar: piece.grammar.length ? piece.grammar : by.grammar,
    phrases: piece.phrases?.length ? piece.phrases : by.phrases,
    words: piece.words.map((old) => {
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
export const carried = ({ translation, structure, syntax, words, phrases = [], grammar, fixes }: Filled): Explained | undefined =>
  translation ? { translation, structure, ...(syntax && { syntax }), phrases, grammar, ...(fixes && { fixes }), words: words.flatMap(({ at, meaning, note }) => (meaning ? [{ at, meaning, ...(note ? { note } : {}) }] : [])) } : undefined
