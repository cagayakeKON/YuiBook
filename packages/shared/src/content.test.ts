import { describe, expect, test } from 'vitest'
import { type Outline, outline, parseOutlineFast, parseTextPackFast, type TextPack, type TextWord, textPack } from './content.ts'
import { tokenHashOf } from './ids.ts'

const words: TextWord[] = [
  { at: [0, 1], lemma: '雨', reading: 'あめ', lemmaReading: 'あめ', pos: 'NOUN' },
  { at: [1, 2], lemma: 'が', pos: 'ADP', type: 'case', form: ['base'] },
]
test('分词指纹只认有序的词位、原形、词性、读音与原形读音', () => {
  const [rain, particle] = words
  if (!rain || !particle) throw Error('没有测试词')
  const original = tokenHashOf(words)
  const annotated = words.map(({ at, lemma, pos, reading, lemmaReading }) => ({ pos, lemmaReading, lemma, at, reading, meaning: '意思', note: '笔记', selected: true }))
  expect(tokenHashOf(annotated)).toBe(original)
  expect(tokenHashOf([particle, rain])).not.toBe(original)
  for (const delta of [{ at: [0, 2] }, { lemma: '飴' }, { pos: 'PROPN' }, { reading: 'あま' }, { lemmaReading: 'あま' }] satisfies Partial<TextWord>[]) {
    expect(tokenHashOf([{ ...rain, ...delta }, particle])).not.toBe(original)
  }
})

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
      words,
      tokenHash: tokenHashOf(words),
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
      sentences: [{ id: 'c002-0001', paragraph: 0, text: '猫。', words: [{ at: [0, 1], lemma: '猫' }], tokenHash: tokenHashOf([{ at: [0, 1], lemma: '猫', pos: 'X' }]) }],
    }
    expect(parseTextPackFast(minimal)).toEqual(textPack.parse(minimal))
  })

  test('任何异常结构都回退到 Zod 并抛出相同校验失败', () => {
    const invalidCases: unknown[] = [
      null,
      { ...validPack, version: Number.NaN },
      { ...validPack, kind: 'unknown' },
      { ...validPack, sentences: [{ ...validPack.sentences[0], tokenHash: undefined }] },
      { ...validPack, sentences: [{ ...validPack.sentences[0], tokenHash: 'bad' }] },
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

describe('PDF 多出来的字段', () => {
  const pageOf = (page: unknown) => ({ ...validPack, blocks: [{ type: 'text', paragraph: 0, style: 'body', page }] })
  const pdfOf = (pdf: unknown) => ({ ...validOutline, pdf })
  test('页码和选项都留得住，没有的不补', () => {
    const pack = pageOf(3)
    expect(parseTextPackFast(pack)).toEqual(textPack.parse(pack))
    expect(parseTextPackFast(pack).blocks?.[0]).toMatchObject({ page: 3 })
    const saved = pdfOf({ direction: 'vertical', margins: false, reflow: true })
    expect(parseOutlineFast(saved)).toEqual(outline.parse(saved))
    expect(parseOutlineFast(saved).pdf).toEqual({ direction: 'vertical', margins: false, reflow: true })
    expect(parseOutlineFast(validOutline)).not.toHaveProperty('pdf')
  })
  test.each([0, -1, 1.5, '3', null])('页码写成 %s 不收', (page) => {
    expect(() => parseTextPackFast(pageOf(page))).toThrow()
    expect(() => textPack.parse(pageOf(page))).toThrow()
  })
  test.each([null, 'vertical', {}, { direction: 'up', margins: true, reflow: true }, { direction: 'auto', margins: 1, reflow: true }])('选项写成 %j 不收', (pdf) => {
    expect(() => parseOutlineFast(pdfOf(pdf))).toThrow()
    expect(() => outline.parse(pdfOf(pdf))).toThrow()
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
