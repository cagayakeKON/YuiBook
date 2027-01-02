import { z } from 'zod'
import { tokenHashOf, tokenHashPattern } from './ids.ts'

/** 词性用通用代码（UPOS），小类和变形也是代码，显示时再翻译成界面语言。 */
export const posCodes = ['NOUN', 'PRON', 'PROPN', 'VERB', 'AUX', 'ADJ', 'ADV', 'CCONJ', 'SCONJ', 'INTJ', 'ADP', 'PART', 'DET', 'NUM', 'X', 'PUNCT'] as const
export const grammarTag = {
  pos: z.enum(posCodes).default('X'),
  type: z.string().optional(),
  form: z.array(z.string()).optional(),
}

/** 文字在原句里的位置：从第几个字符到第几个字符（不含） */
export const range = z.tuple([z.number().int().min(0), z.number().int().min(0)])

export const textWord = z.object({
  at: range,
  lemma: z.string(),
  reading: z.string().optional(),
  lemmaReading: z.string().optional(),
  /** 分词器给的读音，和采用的读音不一样时才有 */
  dictionaryReading: z.string().optional(),
  ...grammarTag,
})
/** 原书印在字上的东西，按位置记，永远不改：注音、强调、夹在字里的图、注释 */
export const textMark = z.object({ at: range, type: z.enum(['ruby', 'em', 'image', 'note']), value: z.string().optional() })
const tokenHash = z.string().regex(tokenHashPattern)
export const textSentence = z.object({
  id: z.string(),
  paragraph: z.number().int(),
  text: z.string(),
  words: z.array(textWord),
  tokenHash,
  marks: z.array(textMark).optional(),
})
/** 一章从上到下有什么。文字只写第几段，内容在 sentences 里 */
export const textBlock = z.discriminatedUnion('type', [
  /** page：PDF 里从第几页开始，从 1 数。别的格式没有 */
  z.object({ type: z.literal('text'), paragraph: z.number().int(), style: z.enum(['body', 'heading', 'quote', 'verse']), page: z.number().int().positive().optional() }),
  z.object({ type: z.literal('image'), file: z.string(), size: z.enum(['page', 'small']), width: z.number(), height: z.number(), alt: z.string() }),
  z.object({ type: z.literal('break') }),
])
export const chapterKind = z.enum(['body', 'front', 'back'])
export const textPack = z.object({
  version: z.number(),
  chapter: z.string(),
  title: z.string().default(''),
  kind: chapterKind.default('body'),
  sentences: z.array(textSentence),
  /** 没有的话，就是一段接一段的正文 */
  blocks: z.array(textBlock).optional(),
})

const POS_SET = new Set<string>(posCodes)
const KIND_SET = new Set<string>(['body', 'front', 'back'])
const MARK_SET = new Set<string>(['ruby', 'em', 'image', 'note'])
const TEXT_STYLE_SET = new Set<string>(['body', 'heading', 'quote', 'verse'])
const IMAGE_SIZE_SET = new Set<string>(['page', 'small'])
const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const isRange = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNonNegInt(v[0]) && isNonNegInt(v[1])

/** 本机已写入的正文包快速校验：结构完全合规时直接返回（避免对上万词逐一走 Zod），任何异常回退到 textPack.parse 给出一致错误。 */
export function parseTextPackFast(raw: unknown): TextPack {
  if (!raw || typeof raw !== 'object') return textPack.parse(raw)
  const obj = raw as Record<string, unknown>
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version) || typeof obj.chapter !== 'string' || !Array.isArray(obj.sentences)) return textPack.parse(raw)
  const title = obj.title === undefined ? '' : obj.title
  const kind = obj.kind === undefined ? 'body' : obj.kind
  if (typeof title !== 'string' || typeof kind !== 'string' || !KIND_SET.has(kind)) return textPack.parse(raw)
  if (obj.blocks !== undefined) {
    if (!Array.isArray(obj.blocks)) return textPack.parse(raw)
    for (let i = 0; i < obj.blocks.length; i++) {
      const b = obj.blocks[i] as Record<string, unknown> | null
      if (!b || typeof b !== 'object') return textPack.parse(raw)
      if (b.type === 'text') {
        if (typeof b.paragraph !== 'number' || !Number.isInteger(b.paragraph) || typeof b.style !== 'string' || !TEXT_STYLE_SET.has(b.style) || (b.page !== undefined && !(isNonNegInt(b.page) && b.page > 0))) return textPack.parse(raw)
      } else if (b.type === 'image') {
        if (typeof b.file !== 'string' || typeof b.size !== 'string' || !IMAGE_SIZE_SET.has(b.size) || typeof b.width !== 'number' || !Number.isFinite(b.width) || typeof b.height !== 'number' || !Number.isFinite(b.height) || typeof b.alt !== 'string') return textPack.parse(raw)
      } else if (b.type !== 'break') {
        return textPack.parse(raw)
      }
    }
  }
  let needsDefaultPos = false
  for (let i = 0; i < obj.sentences.length; i++) {
    const s = obj.sentences[i] as Record<string, unknown> | null
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || typeof s.paragraph !== 'number' || !Number.isInteger(s.paragraph) || typeof s.text !== 'string' || !Array.isArray(s.words) || typeof s.tokenHash !== 'string' || !tokenHashPattern.test(s.tokenHash)) return textPack.parse(raw)
    for (let j = 0; j < s.words.length; j++) {
      const w = s.words[j] as Record<string, unknown> | null
      if (!w || typeof w !== 'object' || !isRange(w.at) || typeof w.lemma !== 'string') return textPack.parse(raw)
      if (w.reading !== undefined && typeof w.reading !== 'string') return textPack.parse(raw)
      if (w.lemmaReading !== undefined && typeof w.lemmaReading !== 'string') return textPack.parse(raw)
      if (w.dictionaryReading !== undefined && typeof w.dictionaryReading !== 'string') return textPack.parse(raw)
      if (w.pos === undefined) needsDefaultPos = true
      else if (typeof w.pos !== 'string' || !POS_SET.has(w.pos)) return textPack.parse(raw)
      if (w.type !== undefined && typeof w.type !== 'string') return textPack.parse(raw)
      if (w.form !== undefined && (!Array.isArray(w.form) || w.form.some((f) => typeof f !== 'string'))) return textPack.parse(raw)
    }
    if (s.marks !== undefined) {
      if (!Array.isArray(s.marks)) return textPack.parse(raw)
      for (let j = 0; j < s.marks.length; j++) {
        const m = s.marks[j] as Record<string, unknown> | null
        if (!m || typeof m !== 'object' || !isRange(m.at) || typeof m.type !== 'string' || !MARK_SET.has(m.type)) return textPack.parse(raw)
        if (m.value !== undefined && typeof m.value !== 'string') return textPack.parse(raw)
      }
    }
  }
  if (needsDefaultPos) return textPack.parse(raw)
  return obj.title === undefined || obj.kind === undefined ? ({ ...obj, title, kind } as TextPack) : (obj as unknown as TextPack)
}

/** 目录快速校验：避免启动时对万句级 seconds 数组逐项走 Zod，异常回退到 outline.parse。 */
export function parseOutlineFast(raw: unknown): Outline {
  if (!raw || typeof raw !== 'object') return outline.parse(raw)
  const obj = raw as Record<string, unknown>
  if (typeof obj.version !== 'number' || !Number.isFinite(obj.version) || typeof obj.parser !== 'number' || !Number.isFinite(obj.parser) || !Array.isArray(obj.chapters)) return outline.parse(raw)
  if (obj.pictures !== undefined && typeof obj.pictures !== 'boolean') return outline.parse(raw)
  if (obj.pdf !== undefined && !pdfOptions.safeParse(obj.pdf).success) return outline.parse(raw)
  let needsDefaults = obj.pictures === undefined
  for (let i = 0; i < obj.chapters.length; i++) {
    const c = obj.chapters[i] as Record<string, unknown> | null
    if (
      !c ||
      typeof c !== 'object' ||
      typeof c.id !== 'string' ||
      typeof c.title !== 'string' ||
      typeof c.kind !== 'string' ||
      !KIND_SET.has(c.kind) ||
      typeof c.characters !== 'number' ||
      !Number.isFinite(c.characters) ||
      typeof c.images !== 'number' ||
      !Number.isFinite(c.images) ||
      typeof c.done !== 'boolean' ||
      !Array.isArray(c.seconds)
    )
      return outline.parse(raw)
    if (c.ruby === undefined) needsDefaults = true
    else if (typeof c.ruby !== 'number' || !Number.isFinite(c.ruby)) return outline.parse(raw)
    if (c.explainVersions !== undefined && (!Array.isArray(c.explainVersions) || c.explainVersions.some((v) => typeof v !== 'string'))) return outline.parse(raw)
    for (let j = 0; j < c.seconds.length; j++) {
      const sec = c.seconds[j]
      if (typeof sec !== 'number' || !Number.isFinite(sec)) return outline.parse(raw)
    }
  }
  if (needsDefaults) return outline.parse(raw)
  return obj as unknown as Outline
}
/** 不用读正文就知道的事。打开应用时只读它，正文读到哪一章才取哪一章 */
export const outlineChapter = z.object({
  id: z.string(),
  title: z.string(),
  kind: chapterKind,
  characters: z.number(),
  images: z.number(),
  /** 原书印了几处注音 */
  ruby: z.number().default(0),
  /** 每句念一遍大约几秒，有几个就是有几句 */
  seconds: z.array(z.number()),
  /** 该章分词完成后按原句顺序保存，统计解释进度无需载入正文。 */
  explainVersions: z.array(z.string()).optional(),
  /** 分词做完了，正文已经存好 */
  done: z.boolean(),
})
/** PDF 是按哪些选项排的。direction：往哪边读；margins：去掉页眉、页脚和页码；reflow：把一行一行的字接回一段 */
export const pdfOptions = z.object({ direction: z.enum(['auto', 'horizontal', 'vertical']), margins: z.boolean(), reflow: z.boolean() })
export const outline = z.object({
  version: z.number(),
  /** 用第几版规则读出来的 */
  parser: z.number(),
  chapters: z.array(outlineChapter),
  /** 插图也都存好了。到这一步导入才算做完 */
  pictures: z.boolean().default(false),
  /** 只有 PDF 有。中断后重新读原文件，要按同样的选项，句子才对得上 */
  pdf: pdfOptions.optional(),
})
/** 找东西用的：每句的文字，每个词在第几句出现过 */
export const findPack = z.object({ version: z.number(), chapter: z.string(), texts: z.array(z.string()), words: z.record(z.string(), z.array(z.number())) })

export const grammarPoint = z.object({
  id: z.string(),
  title: z.string(),
  meaning: z.string(),
  detail: z.string().default(''),
  example: z.string().default(''),
})
/** 一个词，或者连在一起的几个词（词组）在这一句里的意思 */
export const explainWord = z.object({ at: range, meaning: z.string(), note: z.string().optional() })
/** AI 说原形错了的词：对的原形、读音、词性。lemma 空着，是说书里这几个字不是一个词 */
export const wordFix = z.object({ at: range, lemma: z.string(), reading: z.string().optional(), pos: grammarTag.pos })
/** AI 说切错了的一段：这几个字应该怎么切。words 接起来正好是 at 这一段，一字不差 */
export const recut = z.object({ at: range, words: z.array(z.object({ at: range, lemma: z.string(), reading: z.string().optional(), lemmaReading: z.string().optional(), pos: grammarTag.pos, meaning: z.string() })).min(1) })
export const syntax = z
  .array(z.object({ text: z.string().min(1), role: z.string().trim().min(1).max(64), detail: z.string().optional(), target: z.number().int().nonnegative().catch(0) }))
  .min(1)
  .max(128)
export function syntaxOf(text: string, value: unknown) {
  const result = syntax.safeParse(value)
  if (!result.success) return
  const parts = result.data
  // 修饰关系是辅助信息。编号有误时只取消这一条关系。
  for (const [i, p] of parts.entries()) {
    if (p.target > parts.length || p.target === i + 1) p.target = 0
  }
  if (parts.every((p) => p.text.trim()) && parts.map((p) => p.text).join('') === text) return parts

  // 模型可能漏掉标点或合并空白。按顺序逐字对照，其余字符必须都相同。
  // 用原文的 UTF-16 下标切回去，重复短语、换行和补充字符也能正确定位。
  const content = /[^\p{P}\s]/gu
  const source = text.matchAll(content)
  let next = source.next()
  let start = 0
  const aligned: typeof parts = []
  const numbers = new Map<number, number>()
  for (const [i, p] of parts.entries()) {
    const letters = p.text.match(content)
    if (!letters) continue
    for (const c of letters) {
      if (next.done || next.value[0] !== c) return
      next = source.next()
    }
    const end = next.done ? text.length : next.value.index
    aligned.push({ ...p, text: text.slice(start, end) })
    numbers.set(i + 1, aligned.length)
    start = end
  }
  if (!next.done || !aligned.length) return
  for (const p of aligned) p.target = numbers.get(p.target) ?? 0
  return aligned
}
export const explainSentence = z.object({
  id: z.string(),
  sourceVersion: z.string(),
  textVersion: z.number(),
  state: z.enum(['waiting', 'done', 'failed']),
  translation: z.string().default(''),
  syntax: syntax.optional().catch(undefined),
  structure: z.string().default(''),
  words: z.array(explainWord),
  /** 拆开看意思就不对的几个词，例如 気が利く、give up */
  phrases: z.array(explainWord).default([]),
  grammar: z.array(grammarPoint),
  /** 分词认错的词。没有这一项的是以前解释的，或者没有认错的 */
  fixes: z.array(wordFix).optional(),
  /** 分词切错了地方的。没有这一项的意思同上 */
  recuts: z.array(recut).optional(),
})
/** 一句的解释：译文、每个词在这一句里的意思、词组、结构、语法、认错和切错的词 */
export const explained = explainSentence.pick({ translation: true, structure: true, syntax: true, words: true, phrases: true, grammar: true, fixes: true, recuts: true })
export const explainPack = z.object({ version: z.number(), chapter: z.string(), sentences: z.array(explainSentence) })

export const timingPack = z.object({
  version: z.number(),
  chapter: z.string(),
  duration: z.number(),
  /** 句子的编号 → 从第几秒开始。没有时间的句子不写 */
  starts: z.record(z.string(), z.number()),
  /** 后面接着一段原文里没有的声音时，这一句到第几秒结束。平时读到下一句开始 */
  ends: z.record(z.string(), z.number()).default({}),
  /** 这一章的时间是怎么来的。没写就和整份录音一样 */
  by: z.enum(['estimate', 'lyrics', 'align']).optional(),
})
const span = z.tuple([z.number(), z.number()])
/** 识别好的一小段录音。花钱换来的，存着就不用再识别 */
export const heardPack = z.object({
  version: z.number(),
  /** 管录音的第几秒到第几秒 */
  from: z.number(),
  to: z.number(),
  model: z.string(),
  /** 每个词，从第几秒到第几秒。前后各多几秒，和隔壁的重叠 */
  words: z.array(z.tuple([z.string(), z.number(), z.number()])),
  /** 没有人说话的地方 */
  pauses: z.array(span),
})
/** 问过的一句：录音里是不是在这里读的 */
export const askedPack = z.object({ version: z.number(), model: z.string(), here: z.boolean() })

/** 手动改过的分词字段。值留在词本身，所以清空读音也能和未修改区分。 */
const overrides = z.partialRecord(z.enum(['at', 'lemma', 'pos', 'reading', 'lemmaReading']), z.literal(true))
export const word = textWord.extend({ meaning: z.string().default(''), note: z.string().default(''), overrides: overrides.optional() })
/** part：带过来时还缺几个词的意思，仍然可以补。没写的都算齐了 */
const joined = explained.extend({ tokenHash, part: z.literal(true).optional() })
/** 用户改过的一句，或者拆开后的一段 */
export const piece = z.object({
  id: z.string(),
  tokenHash,
  /** 仍对应原句时，记录编辑所依据的分词。改写、拆合产生的独立句子没有此项。 */
  sourceTokenHash: tokenHash.optional(),
  text: z.string(),
  translation: z.string(),
  syntax: syntax.optional().catch(undefined),
  structure: z.string(),
  words: z.array(word),
  phrases: z.array(explainWord).optional(),
  grammar: z.array(grammarPoint),
  /** 合并时从原来几句接过来的解释。不是用户写的，重新解释时换掉 */
  joined: joined.optional(),
  /** 原有字段始终保存简体中文。其他母语只保存解释，按位置对上共用的原文和词。 */
  byNative: z.record(z.string(), explained.extend({ joined: joined.optional() })).optional(),
})

export type PosCode = (typeof posCodes)[number]
export type TextWord = z.infer<typeof textWord>
export type TextSentence = z.infer<typeof textSentence>
export type TextMark = z.infer<typeof textMark>
export type TextBlock = z.infer<typeof textBlock>
export type ChapterKind = z.infer<typeof chapterKind>
export type OutlineChapter = z.infer<typeof outlineChapter>
export type Outline = z.infer<typeof outline>
export type FindPack = z.infer<typeof findPack>
export type TextPack = z.infer<typeof textPack>
export type ExplainPack = z.infer<typeof explainPack>
export type ExplainSentence = z.infer<typeof explainSentence>
/** 一本书里的人名地名怎么翻 */
export const namePack = z.object({
  version: z.number(),
  /** 数的时候有几章做好了 */
  chapters: z.number(),
  names: z.array(z.object({ text: z.string(), translation: z.string() })),
})
export type NamePack = z.infer<typeof namePack>
export type Explained = z.infer<typeof explained>
export type WordFix = z.infer<typeof wordFix>
export type Recut = z.infer<typeof recut>
export type TimingPack = z.infer<typeof timingPack>
export type HeardPack = z.infer<typeof heardPack>
export type GrammarPoint = z.infer<typeof grammarPoint>
export type Word = z.infer<typeof word>
export type Piece = z.infer<typeof piece>

/** 多端合并后，指纹字段和不同母语的拼接解释可能来自不同设备，须逐份核对。 */
export function updatePieceTokens(p: Piece, tokenHash = tokenHashOf(p.words)): Piece {
  const { joined, byNative, ...rest } = p
  const languages = byNative && Object.fromEntries(Object.entries(byNative).map(([key, { joined, ...own }]) => [key, joined?.tokenHash === tokenHash ? { ...own, joined } : own]))
  return { ...rest, tokenHash, ...(joined?.tokenHash === tokenHash && { joined }), ...(languages && { byNative: languages }) }
}

/** 单词着色和列表分组用的五类：名、动、形、副、其他 */
export type WordClass = 'noun' | 'verb' | 'adjective' | 'adverb' | 'other'
export function wordClass(w: { pos: PosCode; type?: string | undefined }): WordClass {
  if (w.pos === 'NOUN' || (w.pos === 'PRON' && w.type !== 'relative')) return 'noun'
  if (w.pos === 'VERB') return 'verb'
  if (w.pos === 'ADJ') return 'adjective'
  if (w.pos === 'ADV' || w.pos === 'CCONJ' || w.pos === 'INTJ') return 'adverb'
  return 'other'
}
/** 助词、助动词这类只有语法作用的词 */
export const isFunctionWord = (w: { pos: PosCode }): boolean => ['ADP', 'PART', 'AUX', 'DET', 'PUNCT'].includes(w.pos)
