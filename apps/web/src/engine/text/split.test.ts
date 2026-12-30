import type { Block, Chapter } from '@yuibook/importer'
import { language } from '@yuibook/languages'
import { textPack, tokenHashOf } from '@yuibook/shared'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { draftChapters, MAX_SENTENCES } from './split.ts'

const ja = language('ja')
const text = (t: string, more: Partial<Extract<Block, { type: 'text' }>> = {}): Block => ({ type: 'text', style: 'body', text: t, marks: [], indented: false, ...more })
const chapter = (blocks: Block[], title = '一'): Chapter => ({ title, kind: 'body', blocks })

describe('书稿分成一章章的句子', () => {
  test('句子按章编号，图片和场景分隔留在原来的位置', () => {
    const image: Block = { type: 'image', file: 'i001.jpg', size: 'page', width: 600, height: 800, alt: '' }
    const [a, b] = draftChapters([chapter([text('第一章　雨', { style: 'heading' }), text('雨が降る。傘がない。'), { type: 'break' }, image, text('晴れた。')]), chapter([text('次の日。')], '二')], ja)

    expect(a?.sentences.map((s) => [s.id, s.paragraph, s.text])).toEqual([
      ['c001-0001', 1, '第一章　雨'],
      ['c001-0002', 2, '雨が降る。'],
      ['c001-0003', 2, '傘がない。'],
      ['c001-0004', 3, '晴れた。'],
    ])
    expect(a?.blocks.map((x) => x.type)).toEqual(['text', 'text', 'break', 'image', 'text'])
    expect(b?.sentences[0]?.id).toBe('c002-0001')
  })
  test('注音和强调跟着句子走，跨句的强调分到每一句上', () => {
    const [a] = draftChapters(
      [
        chapter([
          text('平塚が来た。　比企谷は逃げた。', {
            marks: [
              { at: [0, 1], type: 'ruby', value: 'ひら' },
              { at: [7, 10], type: 'ruby', value: 'ひきがや' },
              { at: [3, 12], type: 'em' },
            ],
          }),
        ]),
      ],
      ja,
    )

    expect(a?.sentences[0]?.marks).toEqual([
      { at: [0, 1], type: 'ruby', value: 'ひら' },
      { at: [3, 6], type: 'em' },
    ])
    expect(a?.sentences[1]?.marks[0]).toEqual({ at: [0, 3], type: 'ruby', value: 'ひきがや' })
  })
  test('标题不切开，诗一行一段', () => {
    const [a] = draftChapters([chapter([text('そうだ。行こう。', { style: 'heading' }), text('古池や\n蛙飛びこむ\n\n水の音', { style: 'verse' })])], ja)

    expect(a?.sentences.map((s) => s.text)).toEqual(['そうだ。行こう。', '古池や', '蛙飛びこむ', '水の音'])
    expect(a?.blocks).toHaveLength(4)
  })
  test('不管怎么写，除了空白一个字都不少，注音都指着原来的字', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ unit: fc.constantFrom(...'雨が降る。「」　！？…a\n'), maxLength: 40 }), { maxLength: 6 }), (paragraphs) => {
        const marks = (t: string) => [...t].flatMap((c, i) => (c === '雨' ? [{ at: [i, i + 1] as [number, number], type: 'ruby' as const, value: 'あめ' }] : []))
        const [a] = draftChapters([chapter(paragraphs.map((t) => text(t, { marks: marks(t) })))], ja)
        const all = a?.sentences.map((s) => s.text).join('') ?? ''
        expect(all.replace(/\s/g, '')).toBe(paragraphs.join('').replace(/\s/g, ''))
        expect(a?.sentences.flatMap((s) => s.marks.map((m) => s.text.slice(...m.at))).join('')).toBe(all.replace(/[^雨]/g, ''))
      }),
    )
  })
})

describe('太长的章切开', () => {
  test('四句在同一段也能切成两章，注音跟着句子，不留空章', () => {
    const block = text('雨が降る。雨が降る。雨が降る。雨が降る。', { marks: [{ at: [10, 11], type: 'ruby', value: 'あめ' }] })
    const list = draftChapters([chapter([block])], ja, 2)
    expect(list.map((x) => x.sentences.length)).toEqual([2, 2])
    expect(list[1]?.sentences[0]).toMatchObject({ paragraph: 1, id: 'c002-0001', marks: [{ at: [0, 1], type: 'ruby', value: 'あめ' }] })
  })
  test.each([MAX_SENTENCES - 1, MAX_SENTENCES, MAX_SENTENCES + 1])('单段 %i 句按真实上限切，句子和标题不丢', (n) => {
    const original = '雨が降る。'.repeat(n)
    const list = draftChapters([chapter([text(original)])], ja)
    expect(list).toHaveLength(Math.ceil(n / MAX_SENTENCES))
    expect(list.every((x) => x.sentences.length > 0 && x.sentences.length <= MAX_SENTENCES && x.title.startsWith('一'))).toBe(true)
    expect(list.flatMap((x) => x.sentences.map((s) => s.text)).join('')).toBe(original)
  })
  const lines = (n: number): Block[] => Array.from({ length: n }, (_, i) => text(`${i}番目の文。`))
  test('在场景分隔处切，标上第几份', () => {
    const list = draftChapters([chapter([...lines(55), { type: 'break' }, ...lines(60)], '長い章'), chapter(lines(3), '次')], ja, 80)

    expect(list.map((d) => [d.id, d.title, d.sentences.length])).toEqual([
      ['c001', '長い章（1/2）', 55],
      ['c002', '長い章（2/2）', 60],
      ['c003', '次', 3],
    ])
  })
  test('没有分隔时在段落处切，每一份都不超过上限，也不丢句子', () => {
    const list = draftChapters([chapter(lines(500))], ja, 80)

    expect(Math.max(...list.map((d) => d.sentences.length))).toBeLessThanOrEqual(80)
    expect(list.flatMap((d) => d.sentences)).toHaveLength(500)
  })
  test('没有超过就不切', () => {
    expect(draftChapters([chapter(lines(80))], ja, 80)).toHaveLength(1)
  })
})
test('PDF 的页码跟着段落，没有页码的不写', () => {
  const [a] = draftChapters([chapter([text('雨。雪。', { page: 3 }), text('風。')])], ja)
  expect(a?.blocks).toEqual([
    { type: 'text', paragraph: 1, style: 'body', page: 3 },
    { type: 'text', paragraph: 2, style: 'body' },
  ])
})
test('一章正文合格式', () => {
  const [a] = draftChapters([chapter([text('雨。')])], ja)
  expect(textPack.parse({ version: 1, chapter: a?.id, title: a?.title, kind: a?.kind, blocks: a?.blocks, sentences: a?.sentences.map((s) => ({ ...s, words: [], tokenHash: tokenHashOf([]) })) }).sentences).toHaveLength(1)
})
