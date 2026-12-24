import { bookmarkId, type CollectionName, recordSchemas } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import type { SampleBook } from '../content/index.ts'
import * as commands from '../index.ts'
import { sampleRecord } from '../start.ts'
import { allCommands, type Call } from './core.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf()
})

const place = (n = 2) => ({ book: shelf.book(), index: n })
const wordOf = (n = 2) => commands.wordDraft(shelf.get().library, place(n), shelf.sentence(n).words[1] as never)
const ownFavorite = () => commands.draftOf(shelf.get(), { kind: 'word', text: '蜻蛉', reading: 'とんぼ', meaning: '蜻蜓', example: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
const firstNoted = () => [...shelf.get().records.notes.keys()][0] as string
const at = (n: number) => ({ bookId: 'yume', sentenceId: shelf.sentence(n).id })
const lookup = (query: string) => commands.rememberLookup({ lang: 'ja', query, meaning: '意思', ref: { type: 'word', lang: 'ja', lemma: query } })

/** 每个命令怎么用一次。before 是用之前要先有的东西 */
const uses: Record<string, { before?: () => Call[]; call: () => Call }> = {
  'book.open': { call: () => commands.openBook({ bookId: 'yume' }) },
  'progress.set': { before: () => [commands.setProgress(at(1))], call: () => commands.setProgress(at(5)) },
  'book.restart': { before: () => [commands.setProgress(at(5))], call: () => commands.restartBook({ bookId: 'yume' }) },
  'book.finish': { call: () => commands.finishBook({ bookId: 'yume' }) },
  'book.add': { call: () => commands.addBook({ book: { ...shelf.book('oz').record, id: 'mine', title: '新的书', sample: false } }) },
  'book.update': { call: () => commands.updateBook({ bookId: 'yume', title: '改过的书名', author: '某人', section: '' }) },
  'book.cover': { call: () => commands.setCover({ bookId: 'yume', cover: { kind: 'title', image: '' }, look: { seed: ['#00704a', 98, 87], shape: 'gem' } }) },
  'book.remove': { call: () => commands.removeBook({ bookId: 'yume' }) },
  'book.restoreSamples': { before: () => [commands.removeBook({ bookId: 'yume' }), commands.removeBook({ bookId: 'oz' })], call: () => commands.restoreSamples({}) },
  'book.reset': {
    before: () => [commands.updateBook({ bookId: 'yume', title: '改过', author: '' }), commands.mergeSentence(at(3)), commands.setTiming({ ...at(6), start: 9 })],
    call: () => commands.resetBook({ original: sampleRecord(shelf.index.books[0] as SampleBook) }),
  },
  'book.voice': { call: () => commands.setVoice({ bookId: 'yume', voice: 'ai' }) },
  'book.speaker': { call: () => commands.setSpeaker({ bookId: 'yume', voice: 'Kore' }) },
  'book.audio': { call: () => commands.setAudio({ bookId: 'yume', audio: null }) },
  'bookmark.add': { call: () => commands.addBookmark(at(4)) },
  'bookmark.remove': { before: () => [commands.addBookmark(at(4))], call: () => commands.removeBookmarks({ ids: [bookmarkId('yume', at(4).sentenceId)] }) },
  'favorite.add': { call: () => commands.addFavorite(ownFavorite()) },
  'favorite.remove': { call: () => commands.removeFavorites({ ids: [firstNoted()] }) },
  'favorite.save': { before: () => [commands.setNote({ favorite: wordOf(), text: '旧笔记' })], call: () => commands.saveFavorite({ favorite: ownFavorite(), note: '新笔记', replaces: wordOf().id }) },
  'favorite.fill': {
    before: () => [commands.addFavorite({ ...wordOf(), meaning: '', detail: '' })],
    call: () => commands.fillFavorites({ list: [{ id: wordOf().id, meaning: '补上的意思', detail: '补上的说明', translation: '补上的译文' }] }),
  },
  'note.set': { call: () => commands.setNote({ favorite: commands.sentenceDraft(place(9)), text: '写点什么' }) },
  'favorite.clearSamples': { call: () => commands.clearSampleFavorites({}) },
  'tag.create': { call: () => commands.createTag({ id: 'new', name: '天气', favorites: [firstNoted()] }) },
  'favorite.tag': { call: () => commands.tagFavorites({ ids: [firstNoted()], add: ['sample-tag-0', 'sample-tag-1'], remove: [] }) },
  'tag.save': { call: () => commands.saveTags({ tags: [{ id: 'sample-tag-1', name: '改名' }], merged: { 'sample-tag-0': 'sample-tag-1' } }) },
  'lookup.remember': { before: () => [lookup('女')], call: () => lookup('女') },
  'lookup.remove': { before: () => [lookup('女')], call: () => commands.forgetLookup({ id: commands.lookupId('ja', '女') }) },
  'lookup.clear': { before: () => [lookup('女'), lookup('髪')], call: () => commands.clearLookups({}) },
  'word.tap': { call: () => commands.tapWord({ lang: 'ja', lemma: '女', reading: 'おんな', ...at(2) }) },
  'sentence.edit': {
    call: () => commands.editSentence({ ...at(2), texts: ['女は長い髪を枕に敷いて、', '輪郭の柔らかな顔を横たえている。'], translations: ['一', '二'], structure: '', words: shelf.sentence(2).words }),
  },
  'sentence.merge': { before: () => [commands.mergeSentence(at(3))], call: () => commands.mergeSentence(at(2)) },
  'sentence.delete': { call: () => commands.deleteSentence(at(4)) },
  'book.rewrite': { before: () => [commands.mergeSentence(at(3))], call: () => commands.rewriteBook({ bookId: 'yume', text: `まえがき。\n${commands.fullText(shelf.book()).replace('静かな声', '小さな声')}\nあとがき。` }) },
  'timing.set': { call: () => commands.setTiming({ ...at(3), start: 12.5 }) },
  'timing.reset': { before: () => [commands.setTiming({ ...at(3), start: 12.5 })], call: () => commands.resetTiming({ bookId: 'yume' }) },
}

/** 记录和由记录算出来的书，全部拿来比 */
const everything = () => {
  const { records, library } = shelf.get()
  return {
    records: Object.fromEntries(Object.entries(records).map(([name, map]) => [name, Object.fromEntries(map as ReadonlyMap<string, unknown>)])),
    books: library.books.map((b) => ({ id: b.id, title: b.title, sentences: b.sentences, recording: b.recording })),
  }
}

describe('每个命令', () => {
  test('都列在这个测试里', () => {
    expect(Object.keys(uses).sort()).toEqual(
      allCommands()
        .map((c) => c.name)
        .sort(),
    )
  })
  test('都有给 agent 看的名字和说明', () => {
    for (const c of allCommands()) {
      expect(c.name).toMatch(/^[a-z]+\.[a-zA-Z]+$/)
      expect(c.description, c.name).not.toBe('')
    }
  })
  test.each(Object.entries(uses))('%s：做了有变化，撤销以后和原来完全一样', (_, { before, call }) => {
    for (const c of before?.() ?? []) shelf.run(c)
    const old = structuredClone(everything())

    const undo = shelf.run(call())
    const changed = structuredClone(everything())
    undo()

    expect(changed).not.toEqual(old)
    expect(everything()).toEqual(old)
  })
  test.each(Object.entries(uses))('%s：写出来的记录都合格式，能原样存盘', (_, { before, call }) => {
    for (const c of before?.() ?? []) shelf.run(c)
    shelf.run(call())
    const { records } = shelf.get()
    for (const name of Object.keys(recordSchemas) as CollectionName[]) {
      for (const r of records[name].values()) {
        expect(recordSchemas[name].parse(r)).toEqual(r)
        expect(JSON.parse(JSON.stringify(r))).toStrictEqual(r)
      }
    }
  })
})

test('撤销只还原自己碰过的，不冲掉后来别的改动', () => {
  const undo = shelf.run(commands.removeBook({ bookId: 'yume' }))
  shelf.run(commands.updateBook({ bookId: 'oz', title: '后来改的', author: '' }))

  undo()

  expect(shelf.book('yume').title).toBe('夢十夜')
  expect(shelf.book('oz').title).toBe('后来改的')
})
test('格式不对的输入不会写进数据', () => {
  const old = structuredClone(everything())
  expect(() => shelf.run(commands.updateBook({ bookId: 'yume', title: '', author: '' }))).toThrow()
  expect(everything()).toEqual(old)
})
