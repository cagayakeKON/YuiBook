import { type Book, SPACE } from '../../data/index.ts'
import type { Ask, LyricsReader } from '../../workers/sound.ts'
import { connect } from '../worker.ts'
import type { LyricReport } from './lyrics.ts'

/** 在后台线程里拿歌词和这本书的原文比。和导入时的原文比，不管用户改过什么 */
export async function compareLyrics({ record }: Book, file: Blob, duration: number | null): Promise<LyricReport> {
  const ask: Ask = { book: { id: record.id, sample: record.sample, chapters: record.chapters }, lyrics: new Uint8Array(await file.arrayBuffer()), duration }
  const reader = connect<LyricsReader>(() => new Worker(new URL('../../workers/sound.ts', import.meta.url), { type: 'module', name: SPACE }), ['compare'])
  return reader.compare(ask).finally(reader.close)
}
