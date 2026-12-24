import { CONTENT_DB, createContentStore } from '../data/content/index.ts'
import { checkLyrics, type LyricReport } from '../engine/align/lyrics.ts'
import { serve } from '../engine/worker.ts'

/** 后台线程：歌词和全书的原文比一遍，画面不会卡住 */
export interface Ask {
  book: { id: string; sample: boolean; chapters: string[] }
  lyrics: Uint8Array
  duration: number | null
}
export interface LyricsReader {
  compare(ask: Ask): Promise<LyricReport>
}
serve<LyricsReader>({
  async compare({ book, lyrics, duration }) {
    const packs = await createContentStore(CONTENT_DB).loadText(book, book.chapters)
    return checkLyrics(lyrics, packs, duration)
  },
})
