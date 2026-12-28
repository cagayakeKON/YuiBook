import type { ResultRef } from '@yuibook/shared'
import { findLocal, getData, nativeLang, type ResultView, resolveResult } from '../../data/index.ts'
import { askPicture, askText, storedAnswer } from '../../engine/explain/index.ts'
import { shrinkImage } from '../../platform/index.ts'
import { loadExamples } from './examples.ts'
import { IMAGE_SIZE, remember } from './store.ts'

/**
 * 快捷查询窗里按了“查询”：和查询画面用同一套先后，书里和收藏里有的、存过的都不花钱，最后才问。
 * 不动查询画面正在看的那一条，查到的照样记进“查过的”。
 */
export async function quickLookup(what: { text: string } | { image: Blob }): Promise<ResultView> {
  const native = nativeLang()
  const ref = await find(what, native)
  const view = resolveResult(getData(), ref)
  if (!view) throw new Error('content.missing')
  remember(view.ref)
  return view
}
async function find(what: { text: string } | { image: Blob }, native: string): Promise<ResultRef> {
  if ('image' in what) return { type: 'free', result: { ...(await askPicture(await shrinkImage(what.image, IMAGE_SIZE), false, native)).result, explainLang: native } }
  const query = what.text.trim()
  const local = findLocal(getData(), query, native, null)
  // 那一章还没有读进来的，当作没有，按存过的回答找
  if (local && resolveResult(getData(), local)) return local
  const known = (await storedAnswer(query, null, native)) ?? (await loadExamples(native)).find((e) => e.query === query) ?? (await askText(query, null, false, native)).result
  return { type: 'free', result: { ...known, explainLang: native } }
}
/** 小窗里放得下的几行：读音、意思、说明，图片里的每一句 */
export function briefOf(r: ResultView): string[] {
  const senses = r.senses.filter((s) => s.meaning && s.meaning !== r.meaning).map((s) => s.meaning)
  return [r.reading === r.query ? '' : r.reading, r.meaning, ...senses, r.note, ...r.lines.flatMap((l) => [l.text, l.meaning])].filter(Boolean).slice(0, 60)
}
