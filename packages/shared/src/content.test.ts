import { describe, expect, test } from 'vitest'
import { type Outline, outline, parseOutlineFast, parseTextPackFast, type TextPack, textPack } from './content.ts'

const validPack: TextPack = {
  version: 1,
  chapter: 'c001',
  title: '第一章',
  kind: 'body',
  sentences: [
    {
      id: 'c001-0001',
      paragraph: 0,
      text: '雨が降っていた。',
      words: [
        { at: [0, 1], lemma: '雨', reading: 'あめ', lemmaReading: 'あめ', pos: 'NOUN' },
        { at: [1, 2], lemma: 'が', pos: 'ADP', type: 'case', form: ['base'] },
      ],
      marks: [{ at: [0, 1], type: 'ruby', value: 'あめ' }],
    },
  ],
  blocks: [{ type: 'text', paragraph: 0, style: 'body' }, { type: 'image', file: 'art.svg', size: 'page', width: 800, height: 1200, alt: '挿絵' }, { type: 'break' }],
}

const validOutline: Outline = {
  version: 1,
  parser: 1,
  pictures: false,
  chapters: [
    {
      id: 'c001',
      title: '第一章',
      kind: 'body',
      characters: 1200,
      images: 1,
      ruby: 3,
      done: true,
      seconds: [0, 4.5],
    },
  ],
}

describe('parseTextPackFast 与 Zod textPack.parse 语义一致', () => {
  test('完整结构与缺省字段返回结果完全一致', () => {
    expect(parseTextPackFast(validPack)).toEqual(textPack.parse(validPack))
    const minimal = {
      version: 1,
      chapter: 'c002',
      sentences: [{ id: 'c002-0001', paragraph: 0, text: '猫。', words: [{ at: [0, 1], lemma: '猫' }] }],
    }
    expect(parseTextPackFast(minimal)).toEqual(textPack.parse(minimal))
  })

  test('任何异常结构都回退到 Zod 并抛出相同校验失败', () => {
    const invalidCases: unknown[] = [
      null,
      { ...validPack, version: Number.NaN },
      { ...validPack, kind: 'unknown' },
      { ...validPack, sentences: [{ ...validPack.sentences[0], words: [{ at: [-1, 1], lemma: '雨', pos: 'NOUN' }] }] },
      { ...validPack, sentences: [{ ...validPack.sentences[0], words: [{ at: [0, 1], lemma: '雨', pos: 'BAD' }] }] },
      { ...validPack, sentences: [{ ...validPack.sentences[0], marks: [{ at: [0, 1], type: 'bad' }] }] },
      { ...validPack, blocks: [{ type: 'image', file: 'a.png', size: 'huge', width: 10, height: 10, alt: '' }] },
      { ...validPack, blocks: [{ type: 'unknown' }] },
    ]
    for (const bad of invalidCases) {
      expect(() => parseTextPackFast(bad)).toThrow()
      expect(() => textPack.parse(bad)).toThrow()
    }
  })
})

describe('parseOutlineFast 与 Zod outline.parse 语义一致', () => {
  test('完整大纲与缺省 ruby / pictures 字段结果一致', () => {
    expect(parseOutlineFast(validOutline)).toEqual(outline.parse(validOutline))
    const noDefaults = {
      version: 1,
      parser: 1,
      chapters: [{ id: 'c001', title: '一', kind: 'front', characters: 10, images: 0, done: false, seconds: [1.2] }],
    }
    expect(parseOutlineFast(noDefaults)).toEqual(outline.parse(noDefaults))
  })

  test('损坏大纲回退到 Zod 并拒绝', () => {
    const bads: unknown[] = [undefined, { version: '1', parser: 1, chapters: [] }, { version: 1, parser: 1, pictures: 'yes', chapters: [] }, { version: 1, parser: 1, chapters: [{ ...validOutline.chapters[0], kind: 'extra' }] }, { version: 1, parser: 1, chapters: [{ ...validOutline.chapters[0], seconds: ['x'] }] }]
    for (const bad of bads) {
      expect(() => parseOutlineFast(bad)).toThrow()
      expect(() => outline.parse(bad)).toThrow()
    }
  })
})
