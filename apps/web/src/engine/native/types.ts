import type { Word } from '@yuibook/shared'
import type { ItemSettlement, NativeHandoffPhase, NativeHandoffRow } from '../../data/index.ts'
import type { Batch, Line, Name } from '../explain/prompt.ts'

export { digestStrings } from '@yuibook/shared'

export { HANDOFF_SCHEMA_VERSION, type ItemSettlement, type NativeHandoffKind, type NativeHandoffPhase } from '../../data/index.ts'

/** 纯可序列化词项（显式白名单复制，绝不含函数、闭包或代理对象） */
export interface SerializableWord {
  at: [number, number]
  lemma: string
  reading?: string
  lemmaReading?: string
  pos: string
  type?: string
}

export interface SerializableExplainLine {
  id: string
  text: string
  tokenHash: string
  words: SerializableWord[]
  ruby?: [number, number][]
}

export interface SerializableExplainItem {
  single?: { batch: number; line: number }
  issue?: import('../../diagnostics.ts').ExplanationIssue
  itemId: string
  bookId: string
  lang: string
  native: string
  title: string
  author: string
  before: string[]
  after: string[]
  names: { text: string; translation: string }[]
  lines: SerializableExplainLine[]
  keys: string[]
  model: string
  pace: 'flex' | 'fast'
  /** 有没有要它重新切词 */
  recut?: boolean
}

export interface SerializableSpeechItem {
  itemId: string
  key: string
  lang: string
  sentenceId: string
  text: string
  voice: string
  style: string
  model: string
  seconds: number
  responseFormat: 'wav' | 'pcm' | 'mp3'
}

export interface SerializableAlignItem {
  itemId: string
  index: number
  from: number
  to: number
  at: number
  folder: string
  path: string
  model: string
  stagedHandle?: string
}

export interface NativeHandoffRecord extends NativeHandoffRow {
  pausedForUpdate?: boolean
  explainItems?: SerializableExplainItem[]
  speechItems?: SerializableSpeechItem[]
  alignItems?: SerializableAlignItem[]
  itemStates: Record<string, ItemSettlement>
  phase: NativeHandoffPhase
}

function cloneWord(w: Word): SerializableWord {
  return {
    at: [Number(w.at[0]), Number(w.at[1])],
    lemma: String(w.lemma),
    ...(w.reading !== undefined ? { reading: String(w.reading) } : {}),
    ...(w.lemmaReading !== undefined ? { lemmaReading: String(w.lemmaReading) } : {}),
    pos: String(w.pos),
    ...(w.type !== undefined ? { type: String(w.type) } : {}),
  }
}

function cloneLine(line: Line): SerializableExplainLine {
  return {
    id: String(line.id),
    text: String(line.text),
    tokenHash: line.tokenHash,
    words: line.words.map(cloneWord),
    ...(line.ruby && { ruby: line.ruby.map(([a, b]): [number, number] => [Number(a), Number(b)]) }),
  }
}

function cloneName(n: Name): { text: string; translation: string } {
  return { text: String(n.text), translation: String(n.translation) }
}

/**
 * 从运行时 Job/Batch 按白名单构造严格可写入 IndexedDB 的纯数据对象，
 * 剔除 jobIn() 返回的 keyOf 函数，提前固化 keys 数组，杜绝 DataCloneError。
 */
export function toSerializableExplainItem(itemId: string, job: Pick<Batch, 'lang' | 'native' | 'title' | 'author' | 'before' | 'after' | 'names' | 'lines' | 'recut'> & { bookId: string }, keys: readonly string[], model: string, pace: 'flex' | 'fast'): SerializableExplainItem {
  return {
    itemId: String(itemId),
    bookId: String(job.bookId),
    lang: String(job.lang),
    native: String(job.native),
    title: String(job.title),
    author: String(job.author),
    before: job.before.map(String),
    after: job.after.map(String),
    names: job.names.map(cloneName),
    lines: job.lines.map(cloneLine),
    keys: keys.map(String),
    model: String(model),
    pace,
    ...(job.recut && { recut: true }),
  }
}

/** 将持久化的纯数据对象还原为 explainPrompt/readExplained 所需的 Batch 视图 */
export function toExplainBatch(meta: SerializableExplainItem): Batch {
  return {
    lang: meta.lang,
    native: meta.native,
    title: meta.title,
    author: meta.author,
    before: meta.before,
    after: meta.after,
    names: meta.names,
    lines: meta.lines as unknown as Line[],
    ...(meta.recut && { recut: true }),
  }
}

/** 构造事务级用量去重键，保证崩溃重放绝不重复入账 */
export function usageDedupKey(space: string, nativeJobId: string, inputDigest: string, itemId: string, requestId?: string): string {
  return ['native-ai', space || 'guest', nativeJobId, inputDigest, itemId, requestId || ''].join('|')
}

export function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const buf = new ArrayBuffer(bin.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
