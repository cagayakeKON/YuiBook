import 'fake-indexeddb/auto'
import { merge, tokenHashOf } from '@yuibook/shared'
import * as fc from 'fast-check'
import { beforeEach, describe, expect, test } from 'vitest'
import { openShelf, type TestShelf } from '../../testing/shelf.ts'
import { addFavorite, deleteSentence, editSentence, endOf, favoriteView, fullText, mergeSentence, resetBook, resetTiming, rewriteBook, sentenceDraft, setTiming, wordDraft, wordText } from '../index.ts'
import { diffLines } from './sentences.ts'

let shelf: TestShelf
beforeEach(async () => {
  shelf = await openShelf({ favorites: false })
})
const at = (n: number, bookId = 'yume') => ({ bookId, sentenceId: shelf.sentence(n, bookId).id })
const edit = (n: number, texts: string[], translations: string[] = [], bookId = 'yume') => {
  const s = shelf.sentence(n, bookId)
  return editSentence({ ...at(n, bookId), texts, translations, structure: s.structure, words: s.words })
}
/** 自己写一个词的意思 */
const write = (n: number, lemma: string, meaning: string) => {
  const s = shelf.sentence(n)
  return shelf.run(editSentence({ ...at(n), texts: [s.text], translations: [s.translation], structure: s.structure, words: s.words.map((w) => (w.lemma === lemma ? { ...w, meaning } : w)) }))
}
const words = (n: number, bookId = 'yume') => shelf.sentence(n, bookId).words.map((w) => wordText(shelf.sentence(n, bookId), w))
const switchTo = (explainLang: string) => {
  const record = shelf.book().record
  shelf.store.write([{ collection: 'books', id: record.id, record: { ...record, explainLang } }])
}
/** 每个词的位置都要落在这一句里，不重叠 */
const wellFormed = (bookId = 'yume') => {
  shelf.all(bookId).forEach((s, i) => {
    expect(s.index).toBe(i)
    expect(s.tokenHash).toBe(tokenHashOf(s.cut ?? s.words))
    let end = 0
    for (const w of s.words) {
      expect(w.at[0]).toBeGreaterThanOrEqual(end)
      end = w.at[1]
    }
    expect(end).toBeLessThanOrEqual(s.text.length)
  })
  const ids = shelf.all(bookId).map((s) => s.id)
  expect(new Set(ids).size).toBe(ids.length)
}

describe('改一句', () => {
  test('两端分别改合句的读音和英文译文，旧的拼接解释不能随译文回来', async () => {
    switchTo('en')
    await shelf.store.retryExplanations('yume')
    shelf.run(mergeSentence(at(2)))
    const record = () => {
      const [r] = shelf.get().records.edits.values()
      if (!r) throw Error('没有合句记录')
      return r
    }
    const base = record()
    const before = shelf.sentence(2)
    expect(base.pieces[0]?.byNative?.en?.joined?.translation).toBeTruthy()
    const undo = shelf.run(editSentence({ ...at(2), texts: [before.text], translations: [before.translation], structure: before.structure, words: before.words.map((w, i) => (i ? w : { ...w, reading: 'かわった' })) }))
    const one = record()
    expect(one.pieces[0]?.byNative?.en?.joined).toBeUndefined()
    undo()
    shelf.run(edit(2, [before.text], ['My own text']))
    const two = record()
    expect(shelf.sentence(2)).toMatchObject({ explained: 'yes', words: before.words, structure: before.structure })
    const same = merge('edits', { record: base, at: 1 }, { record: base, at: 2 }, { record: two, at: 3 }).record
    expect(same?.pieces[0]?.byNative?.en?.joined).toEqual(base.pieces[0]?.byNative?.en?.joined)
    for (const time of [2, 4]) {
      const merged = merge('edits', { record: base, at: 1 }, { record: one, at: time }, { record: two, at: 3 }).record
      if (!merged) throw Error('没有合并结果')
      shelf.store.write([{ collection: 'edits', id: merged.id, record: merged }])
      const s = shelf.sentence(2)
      expect(s.tokenHash).toBe(tokenHashOf(s.words))
      expect(s.words[0]?.reading).toBe('かわった')
      expect(s.translation).toBe('My own text')
      expect(merged.pieces[0]?.byNative?.en?.joined).toBeUndefined()
      expect(s).toMatchObject({ structure: '', explained: 'no' })
      expect(s.words.every((w) => !w.meaning)).toBe(true)
    }
    // 如果收到了来自不同版本的拼接内容，读取时仍须核对，不只在合并时过滤。
    const piece = one.pieces[0]
    if (!piece) throw Error('没有合句')
    shelf.store.write([{ collection: 'edits', id: one.id, record: { ...one, pieces: [{ ...piece, byNative: two.pieces[0]?.byNative }] } }])
    expect(shelf.sentence(2)).toMatchObject({ translation: 'My own text', structure: '', explained: 'no' })
  })
  test('拆开时按各自的位置计算分词指纹，原样合回就能复用原解释', () => {
    const original = shelf.sentence(2)
    const cut = original.text.indexOf('、') + 1
    shelf.run(edit(2, [original.text.slice(0, cut), original.text.slice(cut)], [original.translation]))
    for (const n of [2, 3]) {
      const s = shelf.sentence(n)
      expect(s.tokenHash).toBe(tokenHashOf(s.cut ?? s.words))
      expect(s.tokenHash).not.toBe(original.tokenHash)
    }
    shelf.run(mergeSentence(at(2)))
    expect(shelf.sentence(2)).toMatchObject({ tokenHash: original.tokenHash, explained: 'yes', translation: original.translation })
  })
  test('打开编辑时的语言不随远程切换改变，没改动的 AI 结果也不会变成手写', () => {
    const { text, translation, structure, words } = shelf.sentence(2)
    const from = { native: 'zh-Hans', translation, structure, words }
    switchTo('en')
    shelf.run(edit(2, [text], ['English']))
    shelf.run(editSentence({ ...at(2), from, texts: [text], translations: ['我的译文'], structure, words }))
    expect(shelf.sentence(2).translation).toBe('English')
    switchTo('zh-Hans')
    expect(shelf.sentence(2)).toMatchObject({ translation: '我的译文', structure: '' })
    expect(shelf.sentence(2).words.every((w) => !w.meaning)).toBe(true)
  })
  test('修改译文不丢其他语言的语法、词组和未知字段，恢复原书再撤销也都还在', () => {
    const { text } = shelf.sentence(2)
    shelf.run(edit(2, [text], ['中文']))
    const [record] = shelf.get().records.edits.values()
    const p = record?.pieces[0]
    if (!record || !p) throw Error('没有保存修改')
    const grammar = (meaning: string) => [{ id: 'g', title: '文法', meaning, detail: '', example: '' }]
    const phrases = [{ at: [0, 2] as [number, number], meaning: '词组' }]
    const english = { translation: 'English', structure: '', grammar: grammar('grammar'), phrases: [], words: [{ at: p.words[0]?.at ?? ([0, 1] as [number, number]), meaning: 'word', future: true }] }
    const original = { ...record, extra: 1, pieces: [{ ...p, grammar: grammar('语法'), phrases, future: true, byNative: { en: english } }] }
    shelf.store.write([{ collection: 'edits', id: record.id, record: original }])
    switchTo('ja')
    shelf.run(edit(2, [text], ['日本語']))
    expect(shelf.sentence(2)).toMatchObject({ grammar: [], translation: '日本語' })
    expect(shelf.sentence(2).phrases).toBeUndefined()
    const undo = shelf.run(resetBook({ original: shelf.book().record }))
    expect(shelf.get().records.edits.size).toBe(0)
    undo()
    expect(shelf.get().records.edits.get(record.id)).toMatchObject({ extra: 1, pieces: [{ future: true, byNative: { en: english } }] })
    switchTo('en')
    expect(shelf.sentence(2)).toMatchObject({ grammar: grammar('grammar'), translation: 'English' })
    switchTo('zh-Hans')
    expect(shelf.sentence(2)).toMatchObject({ grammar: grammar('语法'), phrases, translation: '中文' })
  })
  test('旧版手改属于中文。共用原文、读音，但每种语言单独保存译文、结构、词义和注释', () => {
    const old = shelf.sentence(2)
    const word = () => shelf.sentence(2).words.find((w) => w.lemma === '瓜実顔')
    const change = (translation: string, meaning: string, structure: string) => shelf.run(editSentence({ ...at(2), texts: [old.text], translations: [translation], structure, words: shelf.sentence(2).words.map((w) => (w.lemma === '瓜実顔' ? { ...w, meaning, note: meaning, reading: 'よみ' } : w)) }))
    change('中文译文', '中文词义', '中文结构')
    switchTo('en')
    expect(shelf.sentence(2)).toMatchObject({ translation: '', structure: '', grammar: [] })
    expect(word()).toMatchObject({ meaning: '', note: '', reading: 'よみ' })
    change('English', 'oval face', 'structure')
    switchTo('ja')
    expect(shelf.sentence(2).translation).toBe('')
    switchTo('zh-Hans')
    expect(shelf.sentence(2)).toMatchObject({ translation: '中文译文', structure: '中文结构' })
    expect(word()).toMatchObject({ meaning: '中文词义', note: '中文词义' })
    switchTo('en')
    expect(shelf.sentence(2)).toMatchObject({ translation: 'English', structure: 'structure' })
    expect(word()).toMatchObject({ meaning: 'oval face', note: 'oval face' })
  })
  test('拆句、合句各自保留其他语言的手改，撤销还原全部语言', () => {
    const { text } = shelf.sentence(2)
    shelf.run(edit(2, [text], ['中文']))
    write(2, '瓜実顔', '中文词义')
    switchTo('en')
    shelf.run(edit(2, [text], ['English']))
    const split = shelf.run(edit(2, [text.slice(0, 12), text.slice(12)], ['First', 'Second']))
    expect([2, 3].map((n) => shelf.sentence(n).translation)).toEqual(['First', 'Second'])
    switchTo('zh-Hans')
    expect([2, 3].map((n) => shelf.sentence(n).translation)).toEqual(['中文', ''])
    expect(shelf.sentence(3).words.find((w) => w.lemma === '瓜実顔')?.meaning).toBe('中文词义')
    const merged = shelf.run(mergeSentence(at(2)))
    switchTo('en')
    expect(shelf.sentence(2).translation).toBe('FirstSecond')
    merged()
    split()
    expect(shelf.sentence(2).translation).toBe('English')
    switchTo('zh-Hans')
    expect(shelf.sentence(2).translation).toBe('中文')
  })
  test('改了原文，没有改译文：旧的解释对不上了，等着重新查；自己写过的意思还在', () => {
    const word = (lemma: string) => shelf.sentence(2).words.find((w) => w.lemma === lemma)
    write(2, '瓜実顔', '我写的')
    const before = shelf.sentence(2)
    expect(before.translation).not.toBe('')
    const undo = shelf.run(edit(2, [before.text.replace('長い', '短い')], [before.translation]))

    const after = shelf.sentence(2)
    expect(after.text).toContain('短い髪')
    expect(after).toMatchObject({ translation: '', structure: '', grammar: [], explained: 'no' })
    expect(word('瓜実顔')).toMatchObject({ meaning: '我写的', pos: 'NOUN' })
    expect(word('女')?.meaning).toBe('')
    wellFormed()
    undo()
    expect(shelf.sentence(2)).toEqual(before)
  })
  test('分成两行，就拆成两句，第一句沿用原来的编号', () => {
    const { id, text } = shelf.sentence(2)
    const comma = text.indexOf('、') + 1
    shelf.run(edit(2, [text], ['我的译文']))
    shelf.run(edit(2, [text.slice(0, comma), text.slice(comma)], ['我的译文']))

    expect(shelf.texts().slice(2, 4)).toEqual([text.slice(0, comma), text.slice(comma)])
    expect(shelf.sentence(2).id).toBe(id)
    expect(shelf.sentence(3).id).toBe(`${id}.2`)
    // 自己写的译文没有跟着分行，就全部留在第一句上，不会丢
    expect([shelf.sentence(2).translation, shelf.sentence(3).translation]).toEqual(['我的译文', ''])
    wellFormed()
  })
  test('拆开以后，AI 写的整句译文两边都对不上，都等着重新查', () => {
    const { text, translation } = shelf.sentence(2)
    shelf.run(edit(2, [text.slice(0, 5), text.slice(5)], [translation]))
    expect([2, 3].map((n) => [shelf.sentence(n).translation, shelf.sentence(n).explained])).toEqual([
      ['', 'no'],
      ['', 'no'],
    ])
  })
  test('只改了译文，别的不算自己写的，以后还能重新解释', () => {
    const before = shelf.sentence(2)
    shelf.run(edit(2, [before.text], ['我的译文']))
    expect(shelf.sentence(2)).toMatchObject({ translation: '我的译文', structure: before.structure, words: before.words, explained: 'yes' })
    const [record] = shelf.get().records.edits.values()
    expect(record?.pieces[0]).toMatchObject({ translation: '我的译文', structure: '', grammar: [] })
    expect(record?.pieces[0]?.words.every((w) => w.meaning === '')).toBe(true)
  })
  test('译文也分成同样多行，就一句配一行', () => {
    const { text } = shelf.sentence(2)
    shelf.run(edit(2, [text.slice(0, 5), text.slice(5)], ['第一行', '第二行']))
    expect([shelf.sentence(2).translation, shelf.sentence(3).translation]).toEqual(['第一行', '第二行'])
  })
  test('拆开过的再拆，编号不会重', () => {
    const { text } = shelf.sentence(2)
    shelf.run(edit(2, [text.slice(0, 10), text.slice(10)]))
    shelf.run(edit(2, [text.slice(0, 5), text.slice(5, 10)]))
    shelf.run(edit(4, [text.slice(10, 15), text.slice(15)]))
    expect(shelf.texts().slice(2, 6).join('')).toBe(text)
    wellFormed()
  })
  test('没有这一句时什么都不做', () => {
    expect(() => shelf.run(editSentence({ bookId: 'yume', sentenceId: 'c009-0001', texts: ['あ'], translations: [], structure: '', words: [] }))).not.toThrow()
    expect(shelf.get().records.edits.size).toBe(0)
  })
  test('没有这本书时报错', () => {
    expect(() => shelf.run(mergeSentence({ bookId: 'nope', sentenceId: 'c001-0001' }))).toThrow('book.missing')
  })
})

describe('合并和删除', () => {
  test('合并以后，两句的词和译文都在', () => {
    const [a, b] = [shelf.sentence(2), shelf.sentence(3)]
    const together = [...words(2), ...words(3)]
    shelf.run(mergeSentence(at(2)))

    const merged = shelf.sentence(2)
    expect(merged.text).toBe(a.text + b.text)
    expect(merged.translation).toBe(a.translation + b.translation)
    expect(words(2)).toEqual(together)
    wellFormed()
  })
  test('英语合并时中间有空格', () => {
    const [a, b] = [shelf.sentence(0, 'alice').text, shelf.sentence(1, 'alice').text]
    const together = [...words(0, 'alice'), ...words(1, 'alice')]
    shelf.run(mergeSentence(at(0, 'alice')))
    expect(shelf.sentence(0, 'alice').text).toBe(`${a} ${b}`)
    expect(words(0, 'alice')).toEqual(together)
  })
  test('连着合并三句，只留一条修改', () => {
    const three = shelf.texts().slice(2, 5).join('')
    shelf.run(mergeSentence(at(3)))
    shelf.run(mergeSentence(at(2)))
    expect(shelf.sentence(2).text).toBe(three)
    expect(shelf.get().records.edits.size).toBe(1)
    wellFormed()
  })
  test('被并进去的那句，旧编号还找得到', () => {
    const old = shelf.sentence(3).id
    shelf.run(mergeSentence(at(2)))
    expect(shelf.book().indexOf(old)).toBe(2)
  })
  test('最后一句没有下一句，合并什么都不做', () => {
    const last = shelf.book().sentences.length - 1
    shelf.run(mergeSentence(at(last)))
    expect(shelf.get().records.edits.size).toBe(0)
  })
  test('删掉一句，后面的顶上来，旧编号就找不到了', () => {
    const [gone, next] = [shelf.sentence(4), shelf.sentence(5)]
    shelf.run(deleteSentence(at(4)))
    expect(shelf.sentence(4).text).toBe(next.text)
    expect(shelf.book().indexOf(gone.id)).toBe(-1)
    wellFormed()
  })
  test('删掉句子以后，收藏还看得到原句', () => {
    const place = { book: shelf.book(), index: 4 }
    const { text } = shelf.sentence(4)
    shelf.run(addFavorite(sentenceDraft(place)))
    shelf.run(deleteSentence(at(4)))
    const f = [...shelf.get().records.favorites.values()][0]
    expect(f && favoriteView(shelf.get(), f)).toMatchObject({ text, place: null })
  })
  test('只剩一句时不让删', () => {
    const count = shelf.book('alice').sentences.length
    for (let i = 0; i < count + 2; i++) shelf.run(deleteSentence(at(0, 'alice')))
    expect(shelf.book('alice').sentences.length).toBe(1)
  })
  test('拆开以后，收藏的词指到真的有它的那一段', () => {
    const s = shelf.sentence(2)
    const word = s.words.find((w) => w.lemma === '瓜実顔')
    if (!word) throw new Error('示例里没有这个词')
    const draft = wordDraft(shelf.get().library, { book: shelf.book(), index: 2 }, word)
    shelf.run(addFavorite(draft))
    shelf.run(edit(2, [s.text.slice(0, 12), s.text.slice(12)]))
    const f = shelf.get().records.favorites.get(draft.id)
    expect(f && favoriteView(shelf.get(), f).place?.index).toBe(3)
  })
})

describe('改全文', () => {
  test('没有改动时不留下修改', () => {
    shelf.run(rewriteBook({ bookId: 'yume', text: fullText(shelf.book()) }))
    expect(shelf.get().records.edits.size).toBe(0)
  })
  test('没改到的句子，译文都还在', () => {
    const old = shelf.book().sentences
    shelf.run(rewriteBook({ bookId: 'yume', text: fullText(shelf.book()).replace(old[1]?.text ?? '', '腕を組んだ。') }))
    expect(shelf.sentence(1)).toMatchObject({ text: '腕を組んだ。', translation: '' })
    expect(shelf.book().sentences.slice(2)).toEqual(old.slice(2))
  })
  test('在最前面、中间和最后加句子', () => {
    const [first, second, ...rest] = shelf.texts()
    shelf.run(rewriteBook({ bookId: 'yume', text: ['まえがき。', first, 'まんなか。', second, ...rest, 'あとがき。'].join('\n') }))
    expect(shelf.texts()).toEqual(['まえがき。', first, 'まんなか。', second, ...rest, 'あとがき。'])
    // 原来的句子沿用原来的编号和译文
    expect(shelf.all().find((s) => s.text === second)?.translation).not.toBe('')
    wellFormed()
  })
  test('全部删光不算数，书里至少要有一句', () => {
    shelf.run(rewriteBook({ bookId: 'yume', text: '  \n ' }))
    expect(shelf.get().records.edits.size).toBe(0)
  })
  test('随便怎么改，结果都和写的一样', () => {
    const pool = ['一。', '二。', '三。', '四。', '五。']
    const lines = fc.array(fc.constantFrom(...pool, ...shelf.texts('rasho')), { minLength: 1, maxLength: 9 })
    fc.assert(
      fc.property(lines, lines, (a, b) => {
        const undoFirst = shelf.run(rewriteBook({ bookId: 'rasho', text: a.join('\n') }))
        expect(shelf.texts('rasho')).toEqual(a)
        const undoSecond = shelf.run(rewriteBook({ bookId: 'rasho', text: b.join('\n') }))
        expect(shelf.texts('rasho')).toEqual(b)
        wellFormed('rasho')
        undoSecond()
        expect(shelf.texts('rasho')).toEqual(a)
        undoFirst()
      }),
      { numRuns: 60 },
    )
  })
})

describe('找出不同的行', () => {
  test('照着换，就能从旧的变成新的', () => {
    const lines = fc.array(fc.constantFrom<string>('a', 'b', 'c', 'd'), { maxLength: 12 })
    fc.assert(
      fc.property(lines, lines, (old, next) => {
        const result = [...old]
        for (const h of diffLines(old, next).reverse()) result.splice(h.from, h.count, ...h.lines)
        expect(result).toEqual(next)
      }),
    )
  })
  test('一样的就没有不同', () => {
    expect(diffLines(['a', 'b'], ['a', 'b'])).toEqual([])
  })
})

describe('录音的时间', () => {
  const starts = () => shelf.book().recording?.starts ?? []
  test('拆开一句，时间按字数分，还是从小到大', () => {
    const { text } = shelf.sentence(2)
    const [from, to] = [starts()[2] ?? 0, starts()[3] ?? 0]
    shelf.run(edit(2, [text.slice(0, 10), text.slice(10)]))
    expect(starts()[2]).toBe(from)
    expect(starts()[3]).toBeCloseTo(from + ((to - from) * 10) / text.length)
    expect(starts()[4]).toBe(to)
  })
  test('删掉一句，前一句读到下一句开始', () => {
    const next = starts()[5]
    shelf.run(deleteSentence(at(4)))
    expect(starts()[4]).toBe(next)
    expect(starts()).toHaveLength(shelf.book().sentences.length)
  })
  test('自己调过的时间优先，还能一次全部还原', () => {
    const auto = [...starts()]
    shelf.run(setTiming({ ...at(3), start: 12.5 }))
    expect(starts()[3]).toBe(12.5)
    expect(shelf.book().recording?.edited).toBe(true)

    shelf.run(resetTiming({ bookId: 'yume' }))
    expect(starts()).toEqual(auto)
    expect(shelf.book().recording?.edited).toBe(false)
  })
  test('恢复本句、当前录音全书分别可撤销，保留另一份录音的修改', () => {
    const audioId = shelf.book().recording?.audio.id
    if (!audioId) throw new Error('示例应该有录音')
    const before = [...starts()]
    shelf.run(setTiming({ ...at(2), start: 11.1 }))
    shelf.run(setTiming({ ...at(3), start: 15 }))
    const [change] = shelf.get().records.timing_edits.values()
    if (!change) throw new Error('没有写入校对')
    const other = { ...change, id: change.id.replace(audioId, 'other'), audioId: 'other' }
    shelf.store.write([{ collection: 'timing_edits', id: other.id, record: other }])
    const backLine = shelf.run(resetTiming({ ...at(2), audioId }))
    expect(starts()[2]).toBe(before[2])
    expect(starts()[3]).toBe(15)
    const backBook = shelf.run(resetTiming({ bookId: 'yume', audioId }))
    expect(starts()).toEqual(before)
    expect([...shelf.get().records.timing_edits.values()]).toEqual([other])
    backBook()
    backLine()
    expect(starts().slice(2, 4)).toEqual([11.1, 15])
    shelf.run(resetTiming({ bookId: 'yume', audioId: 'other' }))
    expect(shelf.get().records.timing_edits.size).toBe(3)
  })
  test('没有录音的书，调时间什么都不做', () => {
    shelf.run(setTiming({ ...at(1, 'rasho'), start: 3 }))
    expect(shelf.get().records.timing_edits.size).toBe(0)
  })
  test('最后一句读到录音结束', () => {
    const r = shelf.book().recording
    if (!r) throw new Error('示例应该有录音')
    expect(endOf(r, r.starts.length - 1)).toBe(r.duration)
  })
})
