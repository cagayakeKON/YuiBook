import { CONTENT_DB, createContentStore } from '../data/content/index.ts'
import { checkLyrics, type LyricReport } from '../engine/align/lyrics.ts'

/** 后台线程：歌词和全书的原文比一遍，画面不会卡住 */
export interface Ask {
  book: { id: string; sample: boolean; chapters: string[] }
  lyrics: Uint8Array
  duration: number | null
}
export type Reply = { ok: LyricReport } | { error: string }

addEventListener('message', async ({ data }: MessageEvent<Ask>) => {
  const { book, lyrics, duration } = data
  const reply: Reply = await createContentStore(CONTENT_DB)
    .loadText(book, book.chapters)
    .then(async (packs) => ({ ok: await checkLyrics(lyrics, packs, duration) }))
    .catch((error) => ({ error: String(error) }))
  postMessage(reply)
})
