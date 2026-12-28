import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { tokenHashOf } from './ids.ts'
import { clashes, merge, same, sameContent, type Version } from './merge.ts'
import { type CollectionName, type RecordOf, readRecord, recordSchemas } from './records.ts'

const at = <R extends { updatedAt: number }>(record: R): Version<R> => ({ record, at: record.updatedAt })
/** 随机测试里几类记录混着用，不分类型 */
type Any = Version<never>
const gone = (when: number) => ({ record: null, at: when })
const favorite = (change: Partial<RecordOf['favorites']> = {}): RecordOf['favorites'] => recordSchemas.favorites.parse({ id: 'word:ja:女', updatedAt: 1, kind: 'word', lang: 'ja', text: '女', meaning: '女人', source: { from: 'own' }, createdAt: 1, ...change })
const note = (text: string, updatedAt: number, others?: string[]): RecordOf['notes'] => ({ id: 'n', v: 1, updatedAt, text, ...(others && { others }) })
const progress = (change: Partial<RecordOf['progress']>): RecordOf['progress'] => ({ id: 'yume', v: 1, updatedAt: 1, sentenceId: 's1', openedAt: 1, readAt: 1, ...change })

describe('两台设备改了同一条', () => {
  test('各自首次手改时，后写的译文不覆盖先改的读音和主动清空的原形读音', () => {
    const change = (updatedAt: number, edited: boolean, translation: string) => {
      const original = { at: [0, 1] as [number, number], lemma: '雨', pos: 'NOUN' as const, reading: 'あめ', lemmaReading: 'あめ' }
      const words = edited ? [{ at: original.at, lemma: original.lemma, pos: original.pos, reading: 'あま', overrides: { reading: true, lemmaReading: true } }] : [original]
      const piece = { id: 's', text: '雨', sourceTokenHash: tokenHashOf([original]), tokenHash: tokenHashOf(words), translation, structure: '', grammar: [], words }
      return at(recordSchemas.edits.parse({ id: 'b/s', v: 1, updatedAt, bookId: 'b', sentenceId: 's', covers: ['s'], pieces: [piece] }))
    }
    expect(merge('edits', null, change(1, true, ''), change(2, false, '雨水'))).toEqual(change(2, true, '雨水'))
  })
  test('分别改读音和原形，合并后的分词指纹包含两处改动', () => {
    const change = (updatedAt: number, reading: string, lemma: string) => {
      const words = [
        { at: [0, 1] as [number, number], lemma: '雨', pos: 'NOUN' as const, reading },
        { at: [1, 2] as [number, number], lemma, pos: 'NOUN' as const },
      ]
      const piece = { id: 's', text: '雨雲', tokenHash: tokenHashOf(words), translation: '我的', structure: '', grammar: [], words }
      return at(recordSchemas.edits.parse({ id: 'b/s', v: 1, updatedAt, bookId: 'b', sentenceId: 's', covers: ['s'], pieces: [piece] }))
    }
    expect(merge('edits', change(1, 'あめ', '雲'), change(2, 'あま', '雲'), change(3, 'あめ', 'くも'))).toEqual(change(3, 'あま', 'くも'))
  })
  test('同句不同母语同时新建、修改、清空和撤销时各自保留，旧版手改仍能读', () => {
    const translation = (text: string) => ({ translation: text, structure: '', words: [], phrases: [], grammar: [] })
    const change = (updatedAt: number, zh: string, en?: string, ja?: string, text = '原文') => {
      const byNative = { ...(en && { en: translation(en) }), ...(ja && { ja: translation(ja) }) }
      const words = [{ at: [0, 2] as [number, number], pos: 'NOUN' as const, lemma: text, meaning: zh, note: '' }]
      const part = { id: 's', text, ...translation(zh), words, tokenHash: tokenHashOf(words), ...(en || ja ? { byNative } : {}) }
      const record = readRecord('edits', { id: 'b/s', v: 1, updatedAt, bookId: 'b', sentenceId: 's', covers: ['s'], pieces: [part] })
      if (!record) throw Error('手改记录读失败')
      return at(record)
    }
    const zh = change(1, '中文')
    const en = change(2, '', 'English')
    const both = change(2, '中文', 'English')
    expect(merge('edits', null, zh, en)).toEqual(both)
    expect(merge('edits', null, en, zh)).toEqual(both)
    expect(merge('edits', both, change(3, '中文', 'New'), change(4, '中文', 'English', '日本語'))).toEqual(change(4, '中文', 'New', '日本語'))
    expect(merge('edits', both, zh, change(5, '译文', 'English'))).toEqual(change(5, '译文'))
    expect(merge('edits', both, change(3, '', 'New'), change(4, '新', undefined, undefined, '已改'))).toEqual(change(4, '新', undefined, undefined, '已改'))
  })
  const base = favorite({ tags: ['旧'], meaning: '原来' })
  test('收藏改成不同语言时整组保留释义、原句和个人修改，标签仍合并。同语言的新旧客户端仍能合并', () => {
    const a = favorite({ ...base, tags: ['旧', '甲'], detail: '早', own: { meaning: '我写的' }, updatedAt: 3 })
    const b = favorite({ ...base, tags: ['旧', '乙'], explainLang: 'en', meaning: 'woman', updatedAt: 5 })
    const result = merge('favorites', at(base), at(a), at(b)).record
    expect(result).toMatchObject({ explainLang: 'en', meaning: 'woman', detail: '', own: {} })
    expect(result?.own.meaning).toBeUndefined()
    expect(result?.tags).toEqual(['旧', '乙', '甲'])
    const zh = favorite({ ...b, explainLang: 'zh-Hans', meaning: '女人' })
    expect(merge('favorites', at(base), at(a), at(zh)).record).toMatchObject({ meaning: '女人', detail: '早', own: a.own })
  })
  test('两个设备查过同一个词，按最近查询时间保留整条，旧版用更新时间', () => {
    const latest = recordSchemas.lookups.parse({ id: 'l', updatedAt: 5, lang: 'ja', query: '女', meaning: '女人', ref: { type: 'word', lang: 'ja', lemma: '女' } })
    const undo = recordSchemas.lookups.parse({ ...latest, updatedAt: 6, lookedAt: 4, explainLang: 'en', meaning: 'woman', snapshot: { kind: 'word', query: '女', lang: 'ja', meaning: 'woman' } })
    expect(merge('lookups', null, at(latest), at(undo)).record).toEqual({ ...latest, updatedAt: 6 })
    expect(merge('lookups', null, at({ ...latest, updatedAt: 2 }), at(undo)).record).toEqual(undo)
  })
  test('各改各的地方，两边都留', () => {
    const a = favorite({ ...base, meaning: '甲改的', updatedAt: 5 })
    const b = favorite({ ...base, detail: '乙写的', updatedAt: 3 })
    expect(merge('favorites', at(base), at(a), at(b)).record).toMatchObject({ meaning: '甲改的', detail: '乙写的', updatedAt: 5 })
  })
  test('改了同一个地方，用后改的', () => {
    const a = favorite({ ...base, meaning: '早', updatedAt: 3 })
    const b = favorite({ ...base, meaning: '晚', updatedAt: 5 })
    expect(merge('favorites', at(base), at(b), at(a)).record?.meaning).toBe('晚')
  })
  test('复习标记与另一台设备的释义编辑独立合并', () => {
    const flagged = favorite({ ...base, review: true, updatedAt: 2 })
    const changed = favorite({ ...base, meaning: '新义', updatedAt: 3 })
    expect(merge('favorites', at(base), at(flagged), at(changed)).record).toMatchObject({ review: true, meaning: '新义' })
  })
  test('标签：两边加的都加上，两边去掉的都去掉', () => {
    const was = favorite({ tags: ['一', '二', '三'] })
    const a = favorite({ ...was, tags: ['二', '三', '甲'], updatedAt: 3 })
    const b = favorite({ ...was, tags: ['一', '二', '乙'], updatedAt: 5 })
    expect([...(merge('favorites', at(was), at(a), at(b)).record?.tags ?? [])].sort()).toEqual(['乙', '二', '甲'].sort())
  })
  test('自己改的意思和读音，各改一样，两样都留', () => {
    const a = favorite({ ...base, own: { meaning: '我的意思' }, updatedAt: 3 })
    const b = favorite({ ...base, own: { reading: 'じょ' }, updatedAt: 5 })
    expect(merge('favorites', at(base), at(a), at(b)).record?.own).toEqual({ meaning: '我的意思', reading: 'じょ' })
  })
  test('进度：用最后读的那次。只是打开过，不算读过', () => {
    const was = progress({})
    const phone = progress({ sentenceId: 's5', readAt: 10, openedAt: 90, updatedAt: 90 })
    const ipad = progress({ sentenceId: 's50', readAt: 40, openedAt: 30, updatedAt: 40 })
    expect(merge('progress', at(was), at(phone), at(ipad)).record).toMatchObject({ sentenceId: 's50', readAt: 40, openedAt: 90 })
  })
  test('封面和颜色一起换，不拼出谁都没选过的样子', () => {
    const book = (cover: string, seed: string, updatedAt: number): RecordOf['books'] => recordSchemas.books.parse({ id: 'b', updatedAt, title: '书', lang: 'ja', explainLang: 'zh-Hans', chapters: [], look: { seed: [seed, null, null], shape: 'arch' }, cover: { kind: 'image', image: cover }, addedAt: 1 })
    const merged = merge('books', at(book('原', '#000', 1)), at(book('甲', '#aaa', 3)), at(book('乙', '#000', 5)))
    expect(merged.record).toMatchObject({ cover: { image: '乙' }, look: { seed: ['#000', null, null] } })
  })
  test('点过的词，次数取大的', () => {
    const word = (count: number, updatedAt: number): RecordOf['words'] => ({ id: 'w', v: 1, updatedAt, lang: 'ja', lemma: '女', reading: 'おんな', count, bookId: 'yume', sentenceId: 's' })
    expect(merge('words', at(word(1, 1)), at(word(6, 3)), at(word(2, 9))).record?.count).toBe(6)
  })
})

describe('笔记一个字都不能丢', () => {
  test('两边都改了：后写的在前面，另一份留着让用户选', () => {
    expect(merge('notes', at(note('原来', 1)), at(note('甲', 3)), at(note('乙', 5))).record).toEqual(note('乙', 5, ['甲']))
  })
  test('写的一样，就只有一份', () => {
    expect(merge('notes', at(note('原来', 1)), at(note('同', 3)), at(note('同', 5))).record).toEqual(note('同', 5))
  })
  test('一台上选好了，另一台没有动：用选好的', () => {
    const was = note('乙', 5, ['甲'])
    expect(merge('notes', at(was), at(note('甲', 9)), at(was)).record).toEqual(note('甲', 9))
  })
  test('一边删了、一边改了：改过的留下，不管谁在后', () => {
    expect(merge('notes', at(note('原来', 1)), gone(99), at(note('改过', 3))).record?.text).toBe('改过')
  })
  test('没有改过的，删了就是删了', () => {
    expect(merge('notes', at(note('原来', 1)), gone(5), at(note('原来', 1)))).toEqual(gone(5))
  })
  test('刚写过笔记的收藏，也不跟着删，不然笔记没有地方看', () => {
    const base = favorite()
    expect(merge('favorites', at(base), gone(99), at(favorite({ notedAt: 5, updatedAt: 5 }))).record).not.toBeNull()
    expect(merge('favorites', at(base), gone(99), at(favorite({ meaning: '改过', updatedAt: 5 }))).record).toBeNull()
    expect(merge('favorites', at(base), gone(3), at(favorite({ meaning: '改过', updatedAt: 5 }))).record?.meaning).toBe('改过')
  })
})

describe('示例和 AI', () => {
  test('删掉的示例，不会被新装的设备带回来', () => {
    expect(merge('favorites', null, gone(50), at(favorite({ sample: true, updatedAt: 0 }))).record).toBeNull()
  })
  test('用户和 AI 各自加了同一个词：用用户写的，也不写成 AI 存的，标签都要', () => {
    const mine = favorite({ meaning: '我写的', tags: ['甲'], updatedAt: 3, createdAt: 3 })
    const its = favorite({ meaning: 'AI 写的', tags: ['乙'], by: 'Claude', updatedAt: 9, createdAt: 9 })
    const merged = merge('favorites', null, at(its), at(mine)).record
    expect(merged).toMatchObject({ meaning: '我写的', createdAt: 3, updatedAt: 9 })
    expect(merged).not.toHaveProperty('by')
    expect(merged?.tags).toHaveLength(2)
  })
  test('AI 加的，用户后来改了，还看得出是谁加的', () => {
    const its = favorite({ by: 'Claude' })
    expect(merge('favorites', at(its), at(its), at(favorite({ ...its, meaning: '改过', updatedAt: 5 }))).record).toMatchObject({ by: 'Claude', meaning: '改过' })
  })
})

describe('放在一起才看得出不对的', () => {
  const tag = (id: string, name: string): RecordOf['tags'] => ({ id, v: 1, updatedAt: 1, name, order: 1 })
  const edit = (first: string, covers: string[], updatedAt: number): RecordOf['edits'] => ({ id: `b/${first}`, v: 1, updatedAt, bookId: 'b', sentenceId: first, covers, pieces: [] })
  const map = <R extends { id: string }>(...list: R[]) => new Map(list.map((r) => [r.id, r]))
  test('同名的标签合成一个，收藏跟着改', () => {
    const favorites = map(favorite({ id: 'x', tags: ['b', 'c'] }), favorite({ id: 'y', tags: ['a', 'b'] }), favorite({ id: 'z', tags: ['c'] }))
    const found = clashes({ tags: map(tag('b', '天气'), tag('a', '天气 '), tag('c', '人物')), favorites, edits: new Map() })
    expect(found.drop.tags).toEqual(['b'])
    expect(found.favorites.map((f) => [f.id, f.tags])).toEqual([
      ['x', ['a', 'c']],
      ['y', ['a']],
    ])
  })
  test('盖住同一句的两条修改，留后做的那条', () => {
    const both = clashes({ tags: new Map(), favorites: new Map(), edits: map(edit('s3', ['s3', 's4'], 5), edit('s4', ['s4'], 9), edit('s6', ['s6'], 1)) })
    expect(both.drop.edits).toEqual(['b/s3'])
  })
  test('没有不对的，什么都不用改', () => {
    expect(clashes({ tags: map(tag('a', '甲')), favorites: map(favorite({ tags: ['a'] })), edits: map(edit('s1', ['s1'], 1)) })).toEqual({ drop: { tags: [], edits: [] }, favorites: [] })
  })
})

/* ---------------- 随机 ---------------- */

const text = fc.constantFrom('', '甲', '乙', '丙')
const list = fc.uniqueArray(fc.constantFrom('一', '二', '三', '四'))
const time = fc.integer({ min: 0, max: 6 })
const opt = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined })
/** 每一类能改的地方。没写的照样子来 */
const changes: { [K in 'favorites' | 'notes' | 'progress' | 'words' | 'tags' | 'lookups' | 'edits']: fc.Arbitrary<Partial<RecordOf[K]>> } = {
  edits: fc.tuple(text, text, text, text, text).map(([source, translation, meaning, en, ja]) => {
    const other = (translation: string) => ({ translation, structure: '', words: [], phrases: [], grammar: [] })
    const words = [{ at: [0, 1] as [number, number], lemma: source, pos: 'NOUN' as const, meaning, note: '' }]
    return { pieces: source ? [{ id: 's', text: source, translation, structure: '', grammar: [], words, tokenHash: tokenHashOf(words), ...(en || ja ? { byNative: { ...(en && { en: other(en) }), ...(ja && { ja: other(ja) }) } } : {}) }] : [] }
  }),
  favorites: fc.record({ meaning: text, detail: text, tags: list, own: fc.record({ meaning: opt(text), reading: opt(text) }, { requiredKeys: [] }), notedAt: opt(time), createdAt: time, by: opt(fc.constantFrom('Claude', 'ChatGPT')) }) as never,
  notes: fc.record({ text: fc.constantFrom('甲', '乙', '丙'), others: opt(fc.uniqueArray(fc.constantFrom('丁', '戊'), { minLength: 1 })) }) as never,
  progress: fc.record({ sentenceId: fc.constantFrom('s1', 's2', 's3'), readAt: opt(time), openedAt: time }) as never,
  words: fc.record({ count: time, sentenceId: text }),
  tags: fc.record({ name: text, order: time }),
  lookups: fc.record({ meaning: text, lookedAt: opt(time) }) as never,
}
const plain = {
  edits: { id: 'b/s', bookId: 'b', sentenceId: 's', covers: ['s'], pieces: [], v: 1, updatedAt: 1 },
  favorites: favorite(),
  notes: note('原', 1),
  progress: progress({}),
  words: { id: 'w', v: 1, updatedAt: 1, lang: 'ja', lemma: '女', reading: '', count: 0, bookId: 'b', sentenceId: 's' },
  tags: { id: 't', v: 1, updatedAt: 1, name: '标签', order: 0 },
  lookups: { id: 'l', v: 1, updatedAt: 1, lang: 'ja', query: '女', meaning: '', ref: { type: 'word', lang: 'ja', lemma: '女' } },
} as const
type Tested = keyof typeof changes
const versionOf = (name: Tested): fc.Arbitrary<Any> => fc.oneof({ weight: 5, arbitrary: fc.tuple(changes[name] as fc.Arbitrary<object>, time).map(([change, updatedAt]) => at({ ...plain[name], ...change, updatedAt } as never)) }, { weight: 1, arbitrary: time.map(gone) }) as never

describe.each(Object.keys(changes) as Tested[])('随机：%s', (name) => {
  const v = versionOf(name)
  const run = (base: Any | null, a: Any, b: Any) => merge(name as CollectionName, base as never, a as never, b as never) as unknown as Any
  test('谁先谁后算出来一样', () =>
    fc.assert(
      fc.property(fc.option(v), v, v, (base, a, b) => {
        expect(same(run(base, a, b), run(base, b, a))).toBe(true)
      }),
      { numRuns: 400 },
    ))
  test('一边没有动过，就用动过的那边', () =>
    fc.assert(
      fc.property(v, v, (base, a) => {
        if (a.at < base.at) return
        expect(sameContent(run(base, a, base).record, a.record)).toBe(true)
      }),
      { numRuns: 400 },
    ))
  test('合过的再合一次，不变；结果合格式，原来的不改动', () =>
    fc.assert(
      fc.property(fc.option(v), v, v, (base, a, b) => {
        const before = JSON.stringify([base, a, b])
        const once = run(base, a, b)
        expect(same(run(base, once, once), once)).toBe(true)
        if (once.record) expect(recordSchemas[name].safeParse(once.record).success).toBe(true)
        expect(JSON.stringify([base, a, b])).toBe(before)
      }),
      { numRuns: 400 },
    ))
})

/**
 * 几台设备各改各的，随时断网、随时同步，和 RxDB 的做法一样：
 * 交上去时说“我看到的是哪一份”，对不上就拿回服务器的，合并了再交。
 */
describe('随机：几台设备', () => {
  type Name = 'favorites' | 'notes'
  type Step = { device: number; do: 'sync' } | { device: number; do: 'delete' } | { device: number; do: 'write'; change: object }
  interface Device {
    mine: Any
    seen: Any | null
  }
  const steps = (change: fc.Arbitrary<object>): fc.Arbitrary<Step[]> =>
    fc.array(fc.oneof({ weight: 4, arbitrary: fc.record({ device: fc.nat(2), do: fc.constant('write' as const), change }) }, { weight: 3, arbitrary: fc.record({ device: fc.nat(2), do: fc.constant('sync' as const) }) }, { weight: 1, arbitrary: fc.record({ device: fc.nat(2), do: fc.constant('delete' as const) }) }), {
      maxLength: 25,
    })
  function play(name: Name, list: Step[]) {
    let server: Any | null = null
    let clock = 10
    const devices: Device[] = [0, 1, 2].map(() => ({ mine: gone(0) as never, seen: null }))
    const sync = (d: Device) => {
      if (server && !same(server, d.seen)) {
        const touched = d.seen ? !same(d.mine, d.seen) : d.mine.at > 0
        d.mine = touched ? (merge(name, d.seen as never, d.mine as never, server as never) as never) : server
        d.seen = server
      }
      if (d.mine.at > 0 && !same(d.mine, server)) server = d.mine
      d.seen = d.mine.at > 0 ? d.mine : d.seen
    }
    for (const s of list) {
      const d = devices[s.device] as Device
      clock++
      if (s.do === 'sync') sync(d)
      else if (s.do === 'delete') d.mine = d.mine.record ? (gone(clock) as never) : d.mine
      else {
        const record = { ...plain[name], ...(d.mine.record as object | null), ...s.change, updatedAt: clock } as never
        d.mine = { record, at: clock } as never
      }
    }
    for (let i = 0; i < 3; i++) for (const d of devices) sync(d)
    return devices.map((d) => d.mine)
  }
  test.each(['favorites', 'notes'] as const)('%s：都同步完，每台一样', (name) => {
    fc.assert(
      fc.property(steps(changes[name] as fc.Arbitrary<object>), (list) => {
        const [a, b, c] = play(name, list)
        expect(same(a, b) && same(b, c)).toBe(true)
      }),
      { numRuns: 600 },
    )
  })
  test('没有人删、没有人盖掉时，每台写过的笔记都找得到', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray([0, 1, 2], { minLength: 1 }), fc.array(fc.nat(2), { maxLength: 4 }), (writers, early) => {
        const list: Step[] = [...writers.map((device) => ({ device, do: 'write' as const, change: { text: `第${device}台` } })), ...early.map((device) => ({ device, do: 'sync' as const }))]
        const [end] = play('notes', list)
        const kept = end?.record as RecordOf['notes'] | null
        expect([kept?.text, ...(kept?.others ?? [])].sort()).toEqual(writers.map((d) => `第${d}台`).sort())
      }),
      { numRuns: 300 },
    )
  })
})
test('同名应用同时编辑，两份笔记分开记作者；与人工编辑同文时保留人工保护', () => {
  const a = { ...note('一', 2), by: 'AI', appId: 'first' }
  const b = { ...note('二', 3), by: 'AI', appId: 'second' }
  expect(merge('notes', null, at(a), at(b)).record).toMatchObject({ appId: 'second', others: ['一'], otherAuthors: [{ text: '一', by: 'AI', appId: 'first' }] })
  expect(merge('notes', null, at(note('二', 2)), at(b)).record?.by).toBeUndefined()
})
