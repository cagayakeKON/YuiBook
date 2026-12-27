import { tokenHashOf } from '@yuibook/shared'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import type { LyricLine } from './lrc.ts'
import { checkLyrics, sourceOf } from './lyrics.ts'
import { type Matched, matchLyrics, type SourceSentence } from './match.ts'

const book = (...texts: string[]): SourceSentence[] => texts.map((text, i) => ({ id: `s${i + 1}`, text: text.replace('【图】', ''), picture: text.startsWith('【图】') }))
/** 每行隔十秒 */
const lines = (...texts: string[]): LyricLine[] => texts.map((text, i) => ({ n: i + 1, at: i * 10, text }))
const ok = (found: ReturnType<typeof matchLyrics>): Matched => {
  if ('code' in found) throw new Error(JSON.stringify(found))
  return found
}
const STORY = ['こんな夢を見た。', '腕組をして枕元に坐っている。', '「はい」', '女は静かな声で云った。', '「はい」', '自分は確かにこれは死ぬなと思った。']

describe('歌词对回原文', () => {
  test('每行都是一句时，每句都有时间', () => {
    expect(ok(matchLyrics(lines(...STORY), book(...STORY), 60))).toEqual({ starts: { s1: 0, s2: 10, s3: 20, s4: 30, s5: 40, s6: 50 }, ends: {}, lines: 6, unsure: 0, pictures: { places: 0, lines: 0 } })
  })
  test('全角半角、空格不一样也算一样', () => {
    expect(ok(matchLyrics(lines('２年Ｆ組　比企谷'), book('2年F組比企谷'), null)).starts).toEqual({ s1: 0 })
  })
  test('一句分成几行，用第一行的时间；一行有几句，只有第一句有时间', () => {
    expect(ok(matchLyrics(lines('「行こう。', 'そうしよう」と云った。'), book('「行こう。そうしよう」と云った。'), null)).starts).toEqual({ s1: 0 })
    expect(ok(matchLyrics(lines('雨が降る。傘がない。', '晴れた。'), book('雨が降る。', '傘がない。', '晴れた。'), null)).starts).toEqual({ s1: 0, s3: 10 })
  })
  test('按长短断行、断在句子中间的歌词也能用', () => {
    expect(ok(matchLyrics(lines('腕組をして枕', '元に坐ってい', 'る。', '晴れた。'), book('腕組をして枕元に坐っている。', '晴れた。'), null)).starts).toEqual({ s1: 0, s2: 30 })
  })
  test('原文里可以有歌词没有的句子，那几句没有时间', () => {
    const found = ok(matchLyrics(lines(STORY[0] ?? '', STORY[3] ?? '', STORY[5] ?? ''), book(...STORY), null))
    expect(found.starts).toEqual({ s1: 0, s4: 10, s6: 20 })
  })
  test('重复的短句：前后夹着能推出来就用，推不出来就不猜', () => {
    expect(ok(matchLyrics(lines(STORY[3] ?? '', '「はい」', STORY[5] ?? ''), book(...STORY), null)).starts).toEqual({ s4: 0, s5: 10, s6: 20 })
    const found = ok(matchLyrics(lines('雨が降っている。', 'キモい！', '帰ることにした。'), book('雨が降っている。', '猫がいた。', 'キモい！', '犬もいた。', 'キモい！', '鳥もいた。', '帰ることにした。'), null))
    expect(found.starts).toEqual({ s1: 0, s7: 20 })
    expect(found.unsure).toBe(1)
  })
  test('一样的两处，挨着前后行的那一处才对：目录里的章名不会抢走正文的标题', () => {
    expect(ok(matchLyrics(lines('一　雨の夜', '雨が降っている。'), book('目次', '一　雨の夜', '二　雪の朝', '一　雨の夜', '雨が降っている。'), null)).starts).toEqual({ s4: 0, s5: 10 })
  })
  test('只有时间的行，是前一句的结尾', () => {
    expect(ok(matchLyrics([...lines(STORY[0] ?? ''), { n: 2, at: 4, text: '' }, { n: 3, at: 10, text: STORY[1] ?? '' }], book(...STORY), null)).ends).toEqual({ s1: 4 })
  })
})

describe('印在插图里的字', () => {
  const DRAWN = ['登場人物', '比企谷八幡、主人公。', '性格がひねくれている。']
  test('那里有整页的插图，就照常使用，前一句到那里为止', () => {
    const found = ok(matchLyrics(lines('雨が降っている。', ...DRAWN, '自分は確かにこれは死ぬなと思った。'), book('雨が降っている。', '【图】自分は確かにこれは死ぬなと思った。'), null))
    expect(found).toMatchObject({ starts: { s1: 0, s2: 40 }, ends: { s1: 10 }, pictures: { places: 1, lines: 3 } })
  })
  test('插图在书的最后也算', () => {
    const source = sourceOf([
      {
        version: 1,
        chapter: 'c001',
        title: '',
        kind: 'body',
        sentences: [{ id: 'c001-0001', paragraph: 0, text: '雨が降っている。猫がいた。', words: [], tokenHash: tokenHashOf([]) }],
        blocks: [
          { type: 'text', paragraph: 0, style: 'body' },
          { type: 'image', file: 'a.png', size: 'page', width: 1, height: 1, alt: '' },
        ],
      },
    ])
    expect(ok(matchLyrics(lines('雨が降っている。猫がいた。', '主人公。'), source, null)).pictures).toEqual({ places: 1, lines: 1 })
  })
  test('那里没有插图，就列出是哪几行', () => {
    expect(matchLyrics(lines('雨が降っている。', '主人公。', '猫がいた。'), book('雨が降っている。', '猫がいた。'), null)).toEqual({ code: 'lines', lines: [{ n: 2, text: '主人公。', why: 'missing' }] })
  })
  test('有插图，但只是和原文差几个字，不当成插图里的字', () => {
    expect(matchLyrics(lines('雨が降っている。', '黒い猫が一匹だけいたよ。', '帰ることにした。'), book('雨が降っている。', '【图】黒い猫が一匹だけいた。', '帰ることにした。'), null)).toMatchObject({ code: 'lines', lines: [{ n: 2, why: 'missing' }] })
  })
})

describe('不能用的歌词，说得出为什么', () => {
  test('顺序和原文不一样', () => {
    const [a = '', b = '', , d = '', , f = ''] = STORY
    expect(matchLyrics(lines(a, d, b, f), book(...STORY), null)).toMatchObject({ code: 'lines', lines: [{ why: 'order' }] })
  })
  test('时间比前一行早', () => {
    const mixed = lines(...STORY).map((l, i) => (i === 3 ? { ...l, at: 5 } : l))
    expect(matchLyrics(mixed, book(...STORY), null)).toEqual({ code: 'lines', lines: [{ n: 4, text: STORY[3], why: 'time' }] })
  })
  test('别的书的歌词，不列出几千行，只说对不上', () => {
    expect(matchLyrics(lines('吾輩は猫である。', '名前はまだ無い。'), book(...STORY), null)).toEqual({ code: 'different' })
  })
  test('比录音还长', () => {
    expect(matchLyrics(lines(...STORY), book(...STORY), 30)).toEqual({ code: 'longer', lyrics: 50, recording: 30 })
  })
  test('没有带时间的字', async () => {
    expect(matchLyrics([{ n: 1, at: 0, text: '' }], book(...STORY), null)).toEqual({ code: 'empty' })
    expect(await checkLyrics(new TextEncoder().encode('こんな夢を見た。'), [], null)).toEqual({ problem: { code: 'empty' } })
    expect(await checkLyrics(new Uint8Array(10_000_001), [], null)).toEqual({ problem: { code: 'empty' } })
  })
})

test('随便去掉几行，剩下的都不会配错', () => {
  const words = fc.constantFrom('はい。', 'え？', '「うん」', '雨が降る。', '猫がいた。', '彼は静かに笑った。', '……。')
  fc.assert(
    fc.property(fc.array(fc.tuple(words, fc.boolean()), { minLength: 1, maxLength: 40 }), (list) => {
      const source = list.map(([text], i) => ({ id: String(i), text, picture: false }))
      const kept = list.flatMap(([text, keep], i) => (keep ? [{ n: i, at: i, text }] : []))
      const found = matchLyrics(kept, source, null)
      if (!kept.length) {
        expect(found).toEqual({ code: 'empty' })
        return
      }
      // 放得准的不一定就是原来那一句（一样的字，紧挨着的优先），但字一定一样，顺序也不会乱
      const placed = Object.entries(ok(found).starts).sort((a, b) => a[1] - b[1])
      for (const [id, at] of placed) expect(source[Number(id)]?.text).toBe(list[at]?.[0])
      const order = placed.map(([id]) => Number(id))
      expect(order).toEqual([...order].sort((a, b) => a - b))
    }),
  )
})

describe('英语的歌词', () => {
  const ALICE = ['ALICE was beginning to get very tired of sitting by her sister on the bank.', '“And what is the use of a book,” thought Alice, “without pictures or conversations?”', '“Oh dear!', 'Oh dear!', 'I shall be late!”', 'It’s a mock-turtle—that’s all…', 'No!', '‘Yes.’']
  const every = { s1: 0, s2: 10, s3: 20, s4: 30, s5: 40, s6: 50, s7: 60, s8: 70 }
  test('每行都是一句', () => {
    expect(ok(matchLyrics(lines(...ALICE), book(...ALICE), null)).starts).toEqual(every)
  })
  test('弯引号和直引号、长短横线、大小写不一样也算一样', () => {
    const typed = ALICE.map((t) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace('—', '--').replace('ALICE', 'Alice'))
    expect(ok(matchLyrics(lines(...typed), book(...ALICE), null)).starts).toEqual(every)
  })
  test('在单词之间断行', () => {
    expect(ok(matchLyrics(lines('Alice was', 'beginning to get very', 'tired of sitting by her', 'sister on the bank.', 'No!'), book(ALICE[0] ?? '', 'No!'), null)).starts).toEqual({ s1: 0, s2: 40 })
  })
  test('短的一行不会配到别的单词里面去', () => {
    expect(ok(matchLyrics(lines('He sat by the pond.', 'And?', 'She said nothing.'), book('He sat by the pond.', 'The sand? It was wet.', 'And?', 'She said nothing.'), null)).starts).toEqual({ s1: 0, s3: 10, s4: 20 })
  })
  test('少了一个词还是不行', () => {
    expect(matchLyrics(lines('It’s a turtle—that’s all…', ALICE[0] ?? '', ALICE[1] ?? '', ALICE[4] ?? ''), book(...ALICE), null)).toMatchObject({ code: 'lines' })
  })
})
