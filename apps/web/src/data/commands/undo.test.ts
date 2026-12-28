import { bookmarkId, type CollectionName, type RecordOf, recordSchemas, sourceKey, tokenHashOf } from '@yuibook/shared'
import { beforeEach, describe, expect, test } from 'vitest'
import { diagnostics } from '../../diagnostics.ts'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import type { SampleBook } from '../content/index.ts'
import * as commands from '../index.ts'
import { sampleRecord } from '../start.ts'
import { allCommands, type Call, put } from './core.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf()
})

const place = (n = 2) => ({ book: shelf.book(), index: n })
const wordOf = (n = 2) => commands.wordDraft(shelf.get().library, place(n), shelf.sentence(n).words[1] as never)
const ownFavorite = () => commands.draftOf(shelf.get(), { kind: 'word', text: '蜻蛉', reading: 'とんぼ', meaning: '蜻蜓', detail: '', example: '蜻蛉が飛ぶ。', translation: '蜻蜓飞。' })
const firstNoted = () => [...shelf.get().records.notes.keys()][0] as string
const at = (n: number) => ({ bookId: 'yume', sentenceId: shelf.sentence(n).id })
const lookup = (query: string) => commands.rememberLookup({ lang: 'ja', query, meaning: '意思', ref: { type: 'word', lang: 'ja', lemma: query } })

/** 两台设备各写了一份：同步时合出来的样子 */
const twoNotes = (): Call[] => {
  shelf.run(commands.setNote({ favorite: wordOf(), text: '这台写的' }))
  const note = shelf.get().records.notes.get(wordOf().id) as RecordOf['notes']
  shelf.store.write([put('notes', { ...note, others: ['另一台写的'], by: 'Claude' })])
  return []
}

/** 每个命令怎么用一次。before 是用之前要先有的东西 */
const uses: Record<string, { before?: () => Call[]; call: () => Call }> = {
  'book.open': { call: () => commands.openBook({ bookId: 'yume' }) },
  'progress.set': { before: () => [commands.setProgress(at(1))], call: () => commands.setProgress(at(5)) },
  'book.restart': { before: () => [commands.setProgress(at(5))], call: () => commands.restartBook({ bookId: 'yume' }) },
  'book.finish': { call: () => commands.finishBook({ bookId: 'yume' }) },
  'book.add': { call: () => commands.addBook({ book: { ...shelf.book('oz').record, id: 'mine', title: '新的书', sample: false } }) },
  'book.update': { call: () => commands.updateBook({ bookId: 'yume', title: '改过的书名', author: '某人', section: '' }) },
  'book.volumeGuess': {
    before: () => {
      shelf.store.write([put('books', { ...shelf.book().record, title: '第七卷', sample: false })])
      return []
    },
    call: () => commands.saveVolumeGuess({ bookId: 'yume', title: '第七卷', value: '7' }),
  },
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
  'book.moveSentences': {
    before: () => [commands.setProgress(at(5)), commands.mergeSentence(at(3)), commands.tapWord({ lang: 'ja', lemma: '女', reading: 'おんな', ...at(5) })],
    call: () => commands.moveSentences({ bookId: 'yume', moves: { [at(3).sentenceId]: at(8).sentenceId, [at(5).sentenceId]: at(6).sentenceId }, theirs: { version: 1, chapter: at(0).sentenceId.split('-')[0] ?? '', sentences: [] } }),
  },
  'settings.change': { call: () => commands.changeSettings({ place: 'all', values: { theme: 'dark' } }) },
  'bookmark.add': { call: () => commands.addBookmark(at(4)) },
  'bookmark.remove': { before: () => [commands.addBookmark(at(4))], call: () => commands.removeBookmarks({ ids: [bookmarkId('yume', at(4).sentenceId)] }) },
  'favorite.removeSource': {
    before: () => [commands.addFavorite(ownFavorite())],
    call: () => {
      const f = shelf.get().records.favorites.get(ownFavorite().id) as RecordOf['favorites']
      return commands.removeSource({ id: f.id, key: sourceKey(f), updatedAt: f.updatedAt })
    },
  },
  'favorite.review': { before: () => [commands.addFavorite(ownFavorite())], call: () => commands.setWordReview({ id: ownFavorite().id, review: true }) },
  'favorite.add': { call: () => commands.addFavorite(ownFavorite()) },
  'favorite.remove': { call: () => commands.removeFavorites({ ids: [firstNoted()] }) },
  'favorite.save': { before: () => [commands.setNote({ favorite: wordOf(), text: '旧笔记' })], call: () => commands.saveFavorite({ favorite: ownFavorite(), note: '新笔记', replaces: wordOf().id }) },
  'favorite.fill': {
    before: () => [commands.addFavorite({ ...wordOf(), meaning: '', detail: '' })],
    call: () => commands.fillFavorites({ list: [{ id: wordOf().id, meaning: '补上的意思', detail: '补上的说明', translation: '补上的译文' }] }),
  },
  'note.set': { call: () => commands.setNote({ favorite: commands.sentenceDraft(place(9)), text: '写点什么' }) },
  'note.choose': { before: twoNotes, call: () => commands.chooseNote({ id: wordOf().id, text: '另一台写的' }) },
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
  'sentence.refreshTokens': {
    before: () => [commands.editSentence({ ...at(2), texts: [shelf.sentence(2).text], translations: ['手写译文'], structure: '', words: shelf.sentence(2).words })],
    call: () => {
      const s = shelf.sentence(2)
      const words = s.words.map((w, i) => (i ? w : { ...w, reading: 'べつ' }))
      return commands.refreshSentenceTokens({ bookId: 'yume', sentences: [{ id: s.id, paragraph: 0, text: s.text, words, tokenHash: tokenHashOf(words) }] })
    },
  },
  'sentence.merge': { before: () => [commands.mergeSentence(at(3))], call: () => commands.mergeSentence(at(2)) },
  'sentence.delete': { call: () => commands.deleteSentence(at(4)) },
  'book.rewrite': { before: () => [commands.mergeSentence(at(3))], call: () => commands.rewriteBook({ bookId: 'yume', text: `まえがき。\n${commands.fullText(shelf.book()).replace('静かな声', '小さな声')}\nあとがき。` }) },
  'timing.set': { call: () => commands.setTiming({ ...at(3), start: 12.5 }) },
  'timing.reset': { before: () => [commands.setTiming({ ...at(3), start: 12.5 })], call: () => commands.resetTiming({ bookId: 'yume' }) },
}

const timeless = <T extends object>(r: T): T => ({ ...r, updatedAt: 0 })
/** 记录和由记录算出来的书，全部拿来比。时间不比：撤销也是一次改动，时间是撤销的那一刻 */
const everything = () => {
  const { records, library } = shelf.get()
  return {
    records: Object.fromEntries(Object.entries(records).map(([name, map]) => [name, Object.fromEntries([...(map as ReadonlyMap<string, object>)].map(([id, r]) => [id, timeless(r)]))])),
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

test('撤销写的是现在的时间，不然会输给别的设备更早的修改', () => {
  const undo = shelf.run(commands.removeBook({ bookId: 'yume' }))
  const removed = shelf.get().records.books.get('yume')?.updatedAt ?? 0
  undo()
  expect(shelf.book('yume').record.updatedAt).toBeGreaterThan(removed)
})
test('这台设备的时间慢了，改过的还是比原来的新', () => {
  const ahead = { ...shelf.book('yume').record, updatedAt: 9e15 }
  shelf.store.write([{ collection: 'books', id: 'yume', record: ahead }])
  shelf.run(commands.updateBook({ bookId: 'yume', title: '改过', author: '' }))
  expect(shelf.book('yume').record.updatedAt).toBe(9e15 + 1)
})
test('重新存一遍、内容没有变的，不算改过', () => {
  const tags = commands.allTags(shelf.get().records)
  const [first, ...rest] = tags
  shelf.run(commands.saveTags({ tags: [{ id: first?.id ?? '', name: '改名' }, ...rest.map(({ id, name }) => ({ id, name }))] }))
  expect(commands.allTags(shelf.get().records).filter((t) => t.updatedAt > 0)).toMatchObject([{ id: first?.id, name: '改名' }])
})
test('撤销以前别的设备也改了同一条：只还原自己改的那一项', () => {
  const undo = shelf.run(commands.updateBook({ bookId: 'yume', title: '改过的书名', author: '夏目漱石' }))
  shelf.store.write([{ collection: 'books', id: 'yume', record: { ...shelf.book('yume').record, voice: 'ai', updatedAt: 9e14 } }])
  undo()
  expect(shelf.book('yume').record).toMatchObject({ title: '夢十夜', voice: 'ai' })
})
test('只改解释语言，撤销也只恢复该语言，保留同步到的书名和进度', () => {
  const old = shelf.book().record
  const undo = shelf.run(commands.updateBook({ bookId: 'yume', explainLang: 'en' }))
  expect(shelf.book().record).toMatchObject({ lang: old.lang, explainLang: 'en', title: old.title })
  shelf.store.write([put('books', { ...shelf.book().record, title: '新书名', updatedAt: 9e14 })])
  shelf.run(commands.setProgress({ bookId: 'yume', sentenceId: 'c001-0002' }))
  undo()
  expect(shelf.book().record).toMatchObject({ lang: old.lang, explainLang: old.explainLang, title: '新书名' })
  expect(shelf.store.getState().records.progress.get('yume')?.sentenceId).toBe('c001-0002')
})
test('书名后来被另一台改成 B，撤销本机的 A 保留 B，作者照常还原', () => {
  const author = shelf.book().record.author
  const undo = shelf.run(commands.updateBook({ bookId: 'yume', title: 'A', author: '另一个人' }))
  shelf.store.write([put('books', { ...shelf.book().record, title: 'B', updatedAt: 9e14 })])
  undo()
  expect(shelf.book().record).toMatchObject({ title: 'B', author })
})
test('另一台改了新加的收藏，撤销新增不删除别处的修改', () => {
  const draft = ownFavorite()
  const undo = shelf.run(commands.addFavorite(draft))
  const before = shelf.get().records.favorites.get(draft.id) as RecordOf['favorites']
  shelf.store.write([put('favorites', { ...before, meaning: '别处改的', updatedAt: 9e14 })])
  undo()
  expect(shelf.get().records.favorites.get(draft.id)?.meaning).toBe('别处改的')
})
test('撤销以前别的设备把它删了：不放回来', () => {
  shelf.run(commands.addFavorite(ownFavorite()))
  const { id } = ownFavorite()
  const undo = shelf.run(commands.tagFavorites({ ids: [id], add: ['sample-tag-0'], remove: [] }))
  shelf.store.write([{ collection: 'favorites', id, record: null, at: 9e14 }])
  undo()
  expect(shelf.get().records.favorites.has(id)).toBe(false)
})
test('清空查过的再撤销，先后顺序不乱', () => {
  for (const q of ['女', '髪', '星']) shelf.run(lookup(q))
  shelf.run(commands.clearLookups({}))()
  expect(commands.lookupHistory(shelf.get()).map((l) => l.query)).toEqual(['星', '髪', '女'])
})
test('只是打开书，不算读到了新的位置', () => {
  shelf.run(commands.setProgress(at(5)))
  const read = shelf.get().records.progress.get('yume')?.readAt
  shelf.run(commands.openBook({ bookId: 'yume' }))
  expect(shelf.get().records.progress.get('yume')).toMatchObject({ readAt: read, sentenceId: at(5).sentenceId })
})
test('两份笔记选了一份：只留这一份；选的不是 AI 写的，就不再写着是它写的', () => {
  const { id } = wordOf()
  const note = () => shelf.get().records.notes.get(id)
  twoNotes()
  shelf.run(commands.chooseNote({ id, text: '这台写的' }))()
  expect(note()).toMatchObject({ text: '这台写的', others: ['另一台写的'], by: 'Claude' })
  const undo = shelf.run(commands.chooseNote({ id, text: '这台写的' }))
  expect(note()).toMatchObject({ text: '这台写的', by: 'Claude' })
  expect(note()).not.toHaveProperty('others')
  undo()
  shelf.run(commands.chooseNote({ id, text: '另一台写的' }))
  expect(note()).toMatchObject({ text: '另一台写的' })
  expect(note()).not.toHaveProperty('others')
  expect(note()).not.toHaveProperty('by')
  shelf.run(commands.chooseNote({ id: '没有这条', text: '不该有' }))
  expect(shelf.get().records.notes.has('没有这条')).toBe(false)
})
test('改收藏时，谁加的、别的设备写的笔记都留着', () => {
  const draft = ownFavorite()
  shelf.run(commands.saveFavorite({ favorite: draft, note: '我写的', replaces: draft.id }))
  const { favorites, notes } = shelf.get().records
  shelf.store.write([
    { collection: 'favorites', id: draft.id, record: { ...(favorites.get(draft.id) as never as object), by: 'Claude' } as never },
    { collection: 'notes', id: draft.id, record: { ...(notes.get(draft.id) as never as object), others: ['另一份'] } as never },
  ])
  shelf.run(commands.saveFavorite({ favorite: { ...draft, meaning: '换一个意思' }, note: '又改了', replaces: draft.id }))
  expect(shelf.get().records.favorites.get(draft.id)).toMatchObject({ by: 'Claude', meaning: '换一个意思' })
  expect(shelf.get().records.notes.get(draft.id)).toMatchObject({ text: '又改了', others: ['另一份'] })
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

test('在哪种设备上读到的，跟着位置一起换；只是打开一下不动它', () => {
  const place = { bookId: 'yume', sentenceId: at(3).sentenceId }
  const progress = () => shelf.get().records.progress.get('yume')
  shelf.run(commands.setProgress({ ...place, on: 'ipad' }))
  shelf.run(commands.openBook({ bookId: 'yume' }))
  expect(progress()).toMatchObject({ sentenceId: place.sentenceId, on: 'ipad' })
  shelf.run(commands.restartBook({ bookId: 'yume' }))
  expect(progress()).not.toHaveProperty('on')
})
test('别的设备已经加过的书，这里再导入：那边的书名、封面、录音都不动', () => {
  const there = { ...shelf.book('oz').record, id: 'shared', sample: false, title: '改过的书名' }
  shelf.run(commands.addBook({ book: there }))
  const before = shelf.get().records.books.get('shared')
  shelf.run(commands.addBook({ book: { ...there, title: '文件里的书名', audio: null } }))
  expect(shelf.get().records.books.get('shared')).toBe(before)
  shelf.run(commands.removeBook({ bookId: 'shared' }))
  shelf.run(commands.addBook({ book: { ...there, title: '文件里的书名' } }))
  expect(shelf.get().records.books.get('shared')).toMatchObject({ title: '文件里的书名', removedAt: null })
})

test('记录改书、笔记和撤销操作，不记内容或频繁的阅读位置', () => {
  diagnostics.open('check')
  shelf.run(commands.openBook({ bookId: 'yume' }))
  shelf.run(commands.setProgress({ ...at(3), on: 'ipad' }))
  const undo = shelf.run(commands.updateBook({ bookId: 'yume', title: 'Private book title', author: 'private author' }))
  undo()
  shelf.run(commands.setNote({ favorite: wordOf(), text: 'private note' }))
  const text = diagnostics.export()
  expect(text).toContain('book.update')
  expect(text).toContain('reader.open')
  expect(text).toContain('note.set')
  expect(text).toContain('action.undo')
  expect(text).not.toMatch(/private|yume|progress.set/i)
})

test('复习标记不改动释义、笔记与顺序，编辑收藏保留标记', () => {
  const favorite = ownFavorite()
  const { id } = favorite
  shelf.run(commands.saveFavorite({ favorite, note: '原笔记' }))
  const before = shelf.get().records.favorites.get(id)
  const note = shelf.get().records.notes.get(id)
  shelf.run(commands.setWordReview({ id, review: true }))
  expect(shelf.get().records.favorites.get(id)).toEqual({ ...before, review: true, updatedAt: expect.any(Number) })
  expect(shelf.get().records.notes.get(id)).toEqual(note)
  shelf.run(commands.saveFavorite({ favorite, note: '新笔记' }))
  expect(shelf.get().records.favorites.get(id)?.review).toBe(true)
  shelf.run(commands.setWordReview({ id, review: false }))
  expect(shelf.get().records.favorites.get(id)?.review).toBe(false)
})
