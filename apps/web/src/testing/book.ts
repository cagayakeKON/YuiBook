import { language } from '@yuibook/languages'
import { bookRecord, explainVersion, type Outline, sentenceId, type TextPack } from '@yuibook/shared'
import { addBook, contentStore, dataStore, getData, run } from '../data/index.ts'
import { lineOf } from './explain.ts'

/** 放一本自己导入的书上去，还没有任何解释。每一章给几句，词用空格隔开，写法和 lineOf 一样 */
export async function shelve(id: string, chapters: readonly (readonly string[])[]): Promise<void> {
  const lang = language('ja')
  const packs = chapters.map((lines, c): TextPack => {
    const chapter = `c${String(c + 1).padStart(3, '0')}`
    return {
      version: 1,
      chapter,
      title: `第${c + 1}章`,
      kind: 'body',
      sentences: lines.map((source, n) => {
        const line = lineOf(sentenceId(chapter, n + 1), source)
        return { id: line.id, paragraph: n, text: line.text, tokenHash: line.tokenHash, words: line.words.map(({ at, lemma, reading, pos }) => ({ at, lemma, pos, ...(reading ? { reading } : {}) })) }
      }),
    }
  })
  const outline: Outline = {
    version: 1,
    parser: 1,
    pictures: true,
    chapters: packs.map((p) => ({ id: p.chapter, title: p.title, kind: 'body', characters: p.sentences.reduce((n, s) => n + s.text.length, 0), images: 0, ruby: 0, explainVersions: p.sentences.map(explainVersion), seconds: p.sentences.map((s) => lang.seconds(s.text)), done: true })),
  }
  await contentStore.putAll({ [`books/${id}/outline.json`]: outline, ...Object.fromEntries(packs.map((p) => [`books/${id}/text/${p.chapter}.json`, p])) })
  dataStore.setContent([[id, { outline, text: [], explain: [], timing: {} }]])
  run(addBook({ book: bookRecord.parse({ id, updatedAt: 0, addedAt: 0, title: '书', author: '某', lang: 'ja', explainLang: 'zh-Hans', chapters: packs.map((p) => p.chapter), look: { seed: ['#8a5a44', null, null], shape: 'round' }, cover: { kind: 'art' } }) }))
  if (!getData().library.book(id)) throw new Error('没有放上去')
}
