import { expect, test } from 'vitest'
import { decodeText, LIMITS, readBook, readTxt, type TextBlock } from './index.ts'

const texts = (t: string) => readTxt(t).chapters.flatMap((c) => c.blocks.map((b) => (b.type === 'text' ? b.text : '---')))
const encode = (t: string) => new TextEncoder().encode(t)

test('青空文库：注音、着重点、排版说明、开头的说明和末尾的来源', () => {
  const m = readTxt(
    '羅生門\n芥川龍之介\n\n--------------------\n【テキスト中に現れる記号について】\n--------------------\n\n［＃５字下げ］第一章［＃「第一章」は中見出し］\n\n　ある日の暮方《くれがた》の事である。一人の｜下人《げにん》が、羅生門《らしようもん》の下で雨やみ［＃「雨やみ」に傍点］を待っていた。\n\n底本：「全集」\n',
  )
  const [heading, body] = (m.chapters[0]?.blocks ?? []) as TextBlock[]

  expect([m.title, m.authors, m.chapters.map((c) => c.title)]).toEqual(['羅生門', ['芥川龍之介'], ['第一章']])
  expect(heading?.style).toBe('heading')
  expect(body?.text).toBe('ある日の暮方の事である。一人の下人が、羅生門の下で雨やみを待っていた。')
  expect(body?.marks.map((x) => `${x.type} ${body.text.slice(...x.at)} ${x.value ?? ''}`)).toEqual(['ruby 暮方 くれがた', 'ruby 下人 げにん', 'ruby 羅生門 らしようもん', 'em 雨やみ '])
  expect(m.chapters).toHaveLength(1)
})
test('普通 TXT 的长横线只分隔场景，不能吞掉开头或中间的正文', () => {
  const first = 'The day began.'
  for (const source of [`${first}\n----------\nRain.`, `${first}\n----------\nRain.\n----------\nSun.`]) {
    const book = readTxt(source)
    expect(book.title).toBe('')
    expect(book.authors).toEqual([])
    expect(texts(source).filter((t) => t !== '---')).toEqual(source.split('\n').filter((t) => t !== '----------'))
  }
})
test('疑似青空说明没有结束分隔线时不删除文字', () => {
  expect(texts('題名\n作者\n-------------\n【テキスト中に現れる記号について】\n本文')).toContain('題名')
})
test('按标题分章，认不出标题就一整章', () => {
  expect(readTxt('第一章　朝\n起きた。\n第二章　夜\n寝た。').chapters.map((c) => c.title)).toEqual(['第一章　朝', '第二章　夜'])
  expect(readTxt('起きた。\n寝た。').chapters.map((c) => c.title)).toEqual([''])
})
test('符号的一行、连着三个空行是场景分隔', () => {
  expect(texts('一。\n＊　＊　＊\n二。\n\n\n\n三。\n\n四。')).toEqual(['一。', '---', '二。', '---', '三。', '四。'])
})
test('被硬切成短行的英语，按空行分段；Gutenberg 的说明去掉', () => {
  const line = 'Alice was beginning to get very tired of sitting by her sister on the'
  const text = `The Project Gutenberg eBook\n*** START OF THE PROJECT GUTENBERG EBOOK ***\n\nCHAPTER I\n\n${`${line}\nbank.\n\n`.repeat(1)}${`${line}\n${line}\n\n`.repeat(8)}*** END OF THE PROJECT GUTENBERG EBOOK ***\nLicense`

  expect(texts(text).slice(0, 2)).toEqual(['CHAPTER I', `${line} bank.`])
  expect(texts(text).join()).not.toContain('Licen')
})
test('认出 UTF-8、UTF-16、Shift_JIS、EUC-JP 和旧的英语编码', () => {
  expect(decodeText(encode('雨が降る'))).toBe('雨が降る')
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0xe8, 0x96]))).toBe('雨')
  // “あめがふる” 的两种编码
  expect(decodeText(new Uint8Array([0x82, 0xa0, 0x82, 0xdf, 0x82, 0xaa, 0x82, 0xd3, 0x82, 0xe9]))).toBe('あめがふる')
  expect(decodeText(new Uint8Array([0xa4, 0xa2, 0xa4, 0xe1, 0xa4, 0xac, 0xa4, 0xd5, 0xa4, 0xeb]))).toBe('あめがふる')
  expect(decodeText(new Uint8Array([0x93, 0x48, 0x69, 0x94]))).toBe('“Hi”')
})
test('空的文件说明原因', () => {
  expect(() => readBook(encode(' \n \n'))).toThrow('empty')
})
test('TXT 和 EPUB 遵守相同的原文件大小上限，边界可读', () => {
  const limits = { ...LIMITS, file: 3 }
  expect(readBook(encode('雨'), limits).format).toBe('txt')
  expect(() => readBook(encode('雨!'), limits)).toThrow('tooBig')
})
