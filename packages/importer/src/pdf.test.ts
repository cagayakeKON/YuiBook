import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { formatOf, type Manuscript, PDF_DEFAULTS, type PdfOptions, type PdfReport, readBook } from './index.ts'
import { arrange, PartMissing, readPdf } from './pdf/index.ts'
import { pageNumber } from './pdf/margins.ts'
import { common } from './pdf/paragraphs.ts'
import { clean } from './pdf/pieces.ts'
import type { PdfPage } from './pdf/types.ts'
import { packDecoders, packMaps } from './testing/maps.ts'
import { type FakePdf, type FakePdfPage, type FakeText, justify, makePdf, PAPER, typeset } from './testing/pdf.ts'

const part = (name: string) => async () => new Uint8Array(readFileSync(new URL(`./pdf/${name}.zip`, import.meta.url)))
const tools = { maps: part('cmaps'), decoders: part('decoders') }
const load = async (pdf: FakePdf) => (await readPdf(makePdf(pdf), tools)).source
async function read(pdf: FakePdf | FakePdfPage[], options: Partial<PdfOptions> = {}): Promise<{ book: Manuscript; report: PdfReport }> {
  return arrange(await load(Array.isArray(pdf) ? { pages: pdf } : pdf), { ...PDF_DEFAULTS, ...options })
}
const texts = (book: Manuscript, style = 'body') => book.chapters.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'text' && b.style === style ? [b.text] : []))
const titles = (book: Manuscript) => book.chapters.map((c) => c.title)
/** 一个字也不能悄悄少掉 */
const whole = ({ tally }: Manuscript) => {
  expect(tally.characters.read).toBe(tally.characters.source)
  expect(tally.ruby.read).toBe(tally.ruby.source)
}
type Rect = [number, number, number, number]
const lines = (list: string[], more: Partial<FakeText> = {}, x = 60, y = 70, pitch = 14): FakeText[] => list.map((text, i) => ({ text, x, y: y + i * pitch, ...more }))

const RAIN = '雨は朝から降り続いていた。駅までの道は思ったより長く、靴の底に水がしみてきた。'
const SHOP = '店の主人は黙ってうなずき、奥の戸を開けた。灯りの消えた町は、まるで別の場所のように見えた。やがて列車はゆっくりと動き出した。'
const story = (n: number) => Array.from({ length: n }, (_, i) => `\u3000${i + 1}番目の駅で、${i % 3 ? RAIN : SHOP}${i % 2 ? SHOP : ''}`)
const plain = (list: string[]) => list.map((p) => p.trim())

describe('认格式', () => {
  it('看内容认 PDF，开头前面有别的字节也认', () => {
    const pdf = makePdf({ pages: typeset({ paragraphs: [RAIN] }) })
    expect(formatOf(pdf)).toBe('pdf')
    expect(formatOf(new Uint8Array([...new TextEncoder().encode('\n\nHTTP junk\n'), ...pdf]))).toBe('pdf')
    expect(() => readBook(pdf)).toThrow('format')
  })
  it('正文里提到 %PDF 的 TXT 还是 TXT', () => {
    expect(formatOf(new TextEncoder().encode('The header of the file is %PDF-1.7 and startxref comes last.'))).toBe('txt')
  })
})

describe('段落', () => {
  it.each([
    ['横排', false],
    ['竖排', true],
  ])('%s：跨行、跨页接回一段，去掉书名和页码，记下页码', async (_, vertical) => {
    const paragraphs = story(24)
    const { book, report } = await read(typeset({ paragraphs, vertical, header: '雨の駅', footer: '{n}', from: 7 }))
    expect(texts(book)).toEqual(plain(paragraphs))
    expect(report).toMatchObject({ direction: vertical ? 'vertical' : 'horizontal', removed: report.pages * 2, blank: [], garbled: [], failed: [] })
    whole(book)
    const pages = book.chapters.flatMap((c) => c.blocks).map((b) => (b.type === 'text' ? b.page : 0))
    expect(pages[0]).toBe(1)
    expect(pages.at(-1)).toBe(report.pages)
    expect(pages).toEqual([...pages].sort((a = 0, b = 0) => a - b))
  })
  it('没有缩进的对话各是一段，换页后也不接在一起', async () => {
    const paragraphs = ['「どこへ行くの」', '「駅まで。夜になる前に着けると思うけれど、雨がひどいから少し遅れるかもしれない」', ...story(3), '「わかった」', ...story(4), '「ありがとう」']
    expect(texts((await read(typeset({ paragraphs, lines: 7 }))).book)).toEqual(plain(paragraphs))
  })
  it('关掉分段时，每一行自己是一段', async () => {
    const { book } = await read(typeset({ paragraphs: [`\u3000${RAIN}`], letters: 10 }), { reflow: false })
    expect(texts(book)).toHaveLength(4)
    expect(texts(book).join('')).toBe(RAIN)
  })
  it('英语：接上断开的词，留下本来就有的连字号', async () => {
    const page = [
      'Nobody in the village could remember the extraor-',
      'dinary self-respecting keeper, who was twenty-',
      'one years old at the time, and whose best ex-',
      'ample had always been a rather well-',
      'known story about the sea — or so they said—',
      'and most of the other quiet self-',
      'respecting people came to the general co\u00ad',
      'operation of the village.',
    ]
    const { book } = await read([{ texts: [...justify(page), ...justify(['It ended there.'], { y: 60 + 8 * 14, indent: 14 })] }])
    expect(texts(book)).toEqual([
      'Nobody in the village could remember the extraordinary self-respecting keeper, who was twenty-one years old at the time, and whose best example had always been a rather well-known story about the sea — or so they said—and most of the other quiet self-respecting people came to the general cooperation of the village.',
      'It ended there.',
    ])
    whole(book)
  })
  it('英语：小写开头的下一页接着上一页', async () => {
    const full = 'The rain had not stopped since the early morning and nobody'
    const { book } = await read([{ texts: lines([full, full, full]) }, { texts: lines(['could remember the name of the keeper.', 'She folded the letter carefully and put it back in the box']) }])
    expect(texts(book)[0]).toBe(`${full} ${full} ${full} could remember the name of the keeper.`)
  })
  it('符号和两行以上的空白是场景分隔', async () => {
    const [half] = RAIN.split('。') as [string]
    const texts = [...lines([half, half], {}, 60, 60, 18), { text: '＊', x: 200, y: 96 }, ...lines([half, half], {}, 60, 114, 18), ...lines([half, half], {}, 60, 200, 18)]
    const { book } = await read([{ texts }])
    expect(book.chapters[0]?.blocks.map((b) => b.type)).toEqual(['text', 'break', 'text', 'break', 'text'])
    whole(book)
  })
})

describe('分栏和方向', () => {
  const column = (word: string, n: number) => Array.from({ length: n }, (_, i) => `${word} line ${String(i + 1).padStart(2, '0')} runs across it`)
  const two = (left: string[], right: string[], more: FakeText[] = []) => ({ texts: [...more, ...lines(left, {}, 50, 100), ...lines(right, {}, 230, 100)] })
  it('两栏先读完左边，横跨两栏的标题在最前面', async () => {
    const pages = [two(column('Left', 20), column('Right', 20), [{ text: 'A Title Across Both Columns Here', x: 60, y: 50, size: 18 }]), two(column('Third', 20), column('Fourth', 20)), two(column('Fifth', 20), column('Sixth', 20)), two(column('Last', 6), column('End', 2))]
    const { book } = await read(pages, { reflow: false })
    const read1 = book.chapters.flatMap((c) => c.blocks).flatMap((b) => (b.type === 'text' ? [b.text.split(' line')[0]] : []))
    expect([...new Set(read1)]).toEqual(['A Title Across Both Columns Here', 'Left', 'Right', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Last', 'End'])
    whole(book)
  })
  it('竖排上下两段：先读完上面一段', async () => {
    const tier = (y: number, word: string) => Array.from({ length: 16 }, (_, i) => ({ text: `${word}の${'一二三四五六七八九十'[i % 10]}行目は長く続いている`, x: 360 - i * 18, y, size: 9, font: 'down' as const }))
    const { book, report } = await read([{ texts: [...tier(60, '上'), ...tier(330, '下')] }], { reflow: false })
    expect(report.direction).toBe('vertical')
    expect(
      texts(book)
        .map((t) => t[0])
        .join(''),
    ).toBe('上'.repeat(16) + '下'.repeat(16))
  })
  it('横排的字体一个一个往下摆，也认得出是竖排', async () => {
    const paragraphs = story(2)
    const pages = typeset({ paragraphs, vertical: true }).map((p) => ({ texts: p.texts.flatMap((t) => [...t.text].map((c, i) => ({ text: c, x: t.x - 5, y: t.y + i * 10, size: 10, font: 'mapped' as const }))) }))
    const { book, report } = await read(pages)
    expect(report.direction).toBe('vertical')
    expect(texts(book)).toEqual(plain(paragraphs))
  })
  it('竖排里两位数字横着放，外语词躺着放', async () => {
    const down = (text: string, y: number): FakeText => ({ text, x: 300, y, font: 'down' })
    const { book } = await read([{ texts: [down('彼は', 70), { text: '12', x: 294.5, y: 90 }, down('月に', 100), { text: 'London', x: 305, y: 121, turn: 90 }, down('へ行った。それからのことは誰も知らない。', 156)] }])
    expect(texts(book)).toEqual(['彼は12月にLondonへ行った。それからのことは誰も知らない。'])
  })
  it('认错方向时可以自己选', async () => {
    // 疏疏的一格一格，自动会当成横排
    const grid = Array.from({ length: 30 }, (_, i) => ({ text: '山川空海風花雪月星雲'[i % 10] as string, x: 300 - Math.floor(i / 10) * 14, y: 70 + (i % 10) * 14, size: 10, font: 'mapped' as const }))
    expect(texts((await read([{ texts: grid }], { direction: 'vertical' })).book).join('')).toBe('山川空海風花雪月星雲'.repeat(3))
    expect(texts((await read([{ texts: grid }], { direction: 'horizontal' })).book).join('')).toMatch(/^山山山川川川/)
  })
  it('横排和竖排混在一起时各读各的，报告是哪几页；只有一两页时不提醒', async () => {
    const down = typeset({ paragraphs: story(24), vertical: true })
    const across = typeset({ paragraphs: story(14) })
    expect(across.length).toBeGreaterThanOrEqual(3)
    const { book, report } = await read([...down, ...across])
    expect(texts(book)).toEqual(plain([...story(24), ...story(14)]))
    expect(report).toMatchObject({ direction: 'vertical', mixed: across.map((_, i) => down.length + i + 1) })
    expect((await read([...down, ...across.slice(0, 2)])).report.mixed).toEqual([])
  })
  it('整页横过来放的先转正', async () => {
    const page = typeset({ paragraphs: story(2) })[0]
    const turned = { texts: (page?.texts ?? []).map((t) => ({ ...t, x: PAPER[0] - t.y, y: t.x, turn: 90 })) }
    expect(texts((await read([turned])).book)).toEqual(texts((await read([page as FakePdfPage])).book))
    expect(texts((await read([{ ...(page as FakePdfPage), rotate: 180 }])).book)).toEqual(texts((await read([page as FakePdfPage])).book))
  })
})

describe('注音和着重点', () => {
  it.each([
    ['横排', false],
    ['竖排', true],
  ])('%s：小字对到下面的汉字，不混进正文', async (_, vertical) => {
    const at = (text: string, along: number, before: number, size = 10): FakeText => (vertical ? { text, x: 300 + before, y: 70 + along, size, font: 'down' } : { text, x: 60 + along, y: 100 - before, size, font: 'mapped' })
    const beside = vertical ? 8 : 6
    const { book } = await read([
      {
        texts: [at('ある日の暮方、下人が羅生門の下にいた。', 0, 0), at('くれがた', 40, beside, 5), at('げにん', 72.5, beside, 5), at('ら', 102.5, beside, 5), at('しょう', 107.5, beside, 5), at('もん', 122.5, beside, 5), at('・', 152.5, beside, 5), at('・', 162.5, beside, 5), at('その先は誰も知らない。', 0, -18)],
      },
    ])
    const [block] = book.chapters[0]?.blocks ?? []
    if (block?.type !== 'text') throw new Error('没有读出正文')
    expect(block.text).toContain('ある日の暮方、下人が羅生門の下にいた。')
    expect(block.marks.map((m) => [block.text.slice(...m.at), m.value ?? m.type])).toEqual([
      ['暮方', 'くれがた'],
      ['下人', 'げにん'],
      ['羅生門', 'らしょうもん'],
      ['にい', 'em'],
    ])
    whole(book)
  })
  it('对不上汉字的小字不硬塞，算作没有读出来', async () => {
    const { book } = await read([{ texts: [...lines(['雨は朝から', '駅までの道は長く、靴の底に水がしみてきた。'], {}, 60, 100, 18), { text: '降っていた', x: 160, y: 100 }, { text: 'はるか', x: 128, y: 94, size: 5 }] }])
    expect(texts(book).join('')).not.toContain('はるか')
    expect(book.tally.ruby).toEqual({ source: 1, read: 0 })
  })
  it('句尾右上角的注释编号去掉，不当成正文的数字', async () => {
    const { book } = await read([{ texts: [...lines(['Nobody could remember the name of the keeper.', 'He was born in 1987.']), { text: '12', x: 60 + 212, y: 68, size: 5.5 }] }])
    expect(texts(book).join(' ')).toBe('Nobody could remember the name of the keeper. He was born in 1987.')
    whole(book)
  })
})

describe('页眉、页脚和页码', () => {
  it('左右页写不同的字、页码在中间换过写法，也都去掉', async () => {
    const pages = typeset({ paragraphs: story(40) }).map((p, i) => ({ texts: [...p.texts, { text: i % 2 ? '第一章 雨' : '雨の駅', x: i % 2 ? 60 : 300, y: 30, size: 7 }, { text: i < 4 ? (['i', 'ii', 'iii', 'iv'][i] as string) : `- ${i - 3} -`, x: 200, y: 560, size: 7 }] }))
    const { book, report } = await read(pages)
    expect(texts(book)).toEqual(plain(story(40)))
    expect(report.removed).toBe(pages.length * 2)
    whole(book)
  })
  it('选了保留就都留着', async () => {
    const pages = typeset({ paragraphs: story(12), header: '雨の駅', footer: '{n}' })
    const { book, report } = await read(pages, { margins: false })
    expect(texts(book).filter((t) => t === '雨の駅')).toHaveLength(pages.length)
    expect(report.removed).toBe(0)
  })
  it('每章开头的标题、正文里重复的话和数字不是页眉', async () => {
    const paragraphs = Array.from({ length: 5 }, (_, i) => [{ heading: `Chapter ${i + 1}` }, ...story(6), '「雨だ」', '1987']).flat()
    const { book } = await read(typeset({ paragraphs, font: 'mapped' }))
    expect(titles(book)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4', 'Chapter 5'])
    expect(texts(book).filter((t) => t === '「雨だ」')).toHaveLength(5)
    expect(texts(book).filter((t) => t === '1987')).toHaveLength(5)
  })
  it('斜着印的水印不进正文，也不算丢了字', async () => {
    const pages = typeset({ paragraphs: story(12) }).map((p) => ({ texts: [...p.texts, { text: 'SAMPLE COPY', x: 80, y: 300, size: 40, turn: -45 }] }))
    const { book } = await read(pages)
    expect(texts(book)).toEqual(plain(story(12)))
    whole(book)
  })
  it.each([
    ['12', 'digits', 12],
    ['- 7 -', 'digits', 7],
    ['１２ページ', 'digits', 12],
    ['xiv', 'roman', 14],
    ['二十三', 'kanji', 23],
    ['一〇四', 'kanji', 104],
    ['Page 9', 'digits', 9],
  ])('认得页码 %s', (text, kind, value) => {
    expect(pageNumber(text)).toEqual({ kind, value })
  })
  it('不是页码的不认', () => {
    for (const text of ['第一章', '12時', 'Chapter 3', '']) expect(pageNumber(text)).toBeNull()
  })
})

describe('章节', () => {
  const three = (names: string[], size?: number) => typeset({ paragraphs: names.flatMap((heading) => [{ heading, ...(size ? { size } : {}) }, ...story(8)]) })
  const starts = (pages: FakePdfPage[], names: string[]) => names.map((n) => pages.findIndex((p) => p.texts[0]?.text === n))
  it('先用文件自带的目录。书名在最外面时用下一层', async () => {
    const names = ['朝', '手紙', '終点']
    const pages = three(names, 10)
    const at = starts(pages, names)
    const { book } = await read({ pages, bookmarks: [['雨の駅', 0, names.map((n, i) => [n, at[i] as number])]] })
    expect(book.outline).toBe('bookmarks')
    expect(titles(book)).toEqual(['雨の駅\u3000朝', '手紙', '終点'])
    expect(texts(book, 'heading')).toEqual(names)
  })
  it('每页一条的目录不算目录，改用大一号的标题', async () => {
    const pages = three(['朝', '手紙', '終点'])
    const { book } = await read({ pages, bookmarks: pages.map((_, i) => [`Page ${i + 1}`, i]) })
    expect([book.outline, titles(book)]).toEqual(['headings', ['朝', '手紙', '終点']])
  })
  it('字号一样时按写法认，印出来的目次不算', async () => {
    const names = ['第一章\u3000朝', '第二章\u3000手紙', '第三章\u3000終点']
    const contents = { texts: lines(['目次', ...names.map((n, i) => `${n}${'…'.repeat(10)}${i * 4 + 2}`), ...names]) }
    const { book } = await read([contents, ...three(names, 10)])
    expect(book.outline).toBe('titles')
    expect(titles(book).slice(-3)).toEqual(names)
    expect(book.chapters.slice(0, -3).every((c) => c.kind === 'front')).toBe(true)
  })
  it('只有数字的标题要一个接一个往上数', async () => {
    const { book } = await read(three(['1', '2', '3', '4'], 10))
    expect(titles(book)).toEqual(['1', '2', '3', '4'])
    // 1987 不是接着数的
    expect(titles((await read(three(['1987', '2', '30'], 10))).book)).toEqual([''])
  })
  it('什么都没有的长书切成几份，不从一段中间切', async () => {
    const paragraphs = story(500)
    const { book } = await read(typeset({ paragraphs, lines: 26 }))
    expect(book.outline).toBe('pages')
    expect(book.chapters.length).toBeGreaterThan(2)
    expect(book.chapters.every((c) => c.title === '' && c.kind === 'body')).toBe(true)
    expect(texts(book)).toEqual(plain(paragraphs))
    whole(book)
  })
  it('文件里的书名和作者，软件自动填的不要', async () => {
    expect((await read({ title: '雨の駅 上', author: '灯 太郎', pages: typeset({ paragraphs: story(3) }) })).book).toMatchObject({ format: 'pdf', title: '雨の駅 上', authors: ['灯 太郎'], cover: null })
    for (const title of ['Microsoft Word - 原稿.docx', 'untitled', 'scan_001.pdf']) expect((await read({ title, author: 'user', pages: typeset({ paragraphs: story(3) }) })).book).toMatchObject({ title: '', authors: [] })
  })
})

describe('长书', () => {
  const page = (rows: string[]): PdfPage => ({ width: 420, height: 595, tilted: [], unknown: 0, foreign: 0, letters: rows.join('').length, pieces: rows.map((text, n) => ({ text, x: 370 - n * 20, y: 60, w: 12, h: text.length * 12, size: 12, flow: 'down' })) })
  it('整本只有一段，换六次选项也很快。越接越慢的话，这里会超时', () => {
    const source = { pages: Array.from({ length: 100 }, () => page(Array.from({ length: 16 }, () => '雨は朝から降り続いていた駅までの道は思ったより長く靴の底に水がしみてきた'))), title: '', authors: [], language: null, bookmarks: [] }
    for (const reflow of [true, false, true, true, false, true]) {
      const { book } = arrange(source, { ...PDF_DEFAULTS, reflow })
      expect(texts(book)).toHaveLength(reflow ? 1 : 1600)
    }
  })
  it('每一行到哪里都不一样时，找共同的边也不用两两比较', () => {
    // 十万行，两两比较要几十秒
    let n = 7
    const roll = () => {
      n = (n * 1103515245 + 12345) & 0x7fffffff
      return n / 0x7fffffff
    }
    const values = Array.from({ length: 100_000 }, (_, i) => (i % 5 ? 170 + roll() * 130 : 350))
    expect(common(values, 1, 'to')).toBeCloseTo(350)
  })
  it('一个字一个字画的竖排接成一列，排出来和整列画的一样', async () => {
    const pages = typeset({ paragraphs: story(6), vertical: true })
    const single = pages.map(({ texts: list }) => ({ texts: list.flatMap((t) => (t.font === 'down' ? [...t.text].map((text, i) => ({ ...t, text, x: t.x - 5, y: t.y + i * 10, font: 'mapped' as const })) : [t])) }))
    const source = await load({ pages: single })
    expect(source.pages[0]?.pieces.length).toBeLessThan(40)
    const { book, report } = arrange(source, PDF_DEFAULTS)
    expect(report.direction).toBe('vertical')
    expect(texts(book)).toEqual(plain(story(6)))
    whole(book)
  })
})

describe('文字的写法', () => {
  it('部首和竖排专用的标点换回平常的字，看不见的去掉', () => {
    expect(clean('⼀⽇⾬⻑⼾⻘︒﹁')).toEqual({ text: '一日雨長戸青。「', unknown: 0, foreign: 0 })
    expect(clean('雨 の 駅')).toMatchObject({ text: '雨の駅' })
    expect(clean('第一章 雨')).toMatchObject({ text: '第一章 雨' })
    expect(clean('a\u200bb\ue000\ufffd')).toEqual({ text: 'ab', unknown: 2, foreign: 0 })
  })
  it('没有内嵌对应关系的日语要用编码表，只拿一次', async () => {
    const get = vi.fn(tools.maps)
    const across = await readPdf(makePdf({ pages: typeset({ paragraphs: story(6), font: 'across' }) }), { ...tools, maps: get })
    expect(texts(arrange(across.source, PDF_DEFAULTS).book)).toEqual(plain(story(6)))
    expect(get).toHaveBeenCalledTimes(1)
    await readPdf(makePdf({ pages: typeset({ paragraphs: story(6) }) }), { ...tools, maps: get })
    expect(get).toHaveBeenCalledTimes(1)
  })
  it('拿不到编码表时说清楚，不把读不出的字悄悄丢掉', async () => {
    const offline = async () => {
      throw new TypeError('Failed to fetch')
    }
    await expect(readPdf(makePdf({ pages: typeset({ paragraphs: story(6), font: 'across' }) }), { ...tools, maps: offline })).rejects.toBeInstanceOf(PartMissing)
  })
  it('图片解码器的包和装着的 pdf.js 是同一个版本，带着版权说明', async () => {
    const folder = new URL('../node_modules/pdfjs-dist/wasm/', import.meta.url)
    const packed = packDecoders(readdirSync(folder).map((name) => [name, readFileSync(new URL(name, folder))]))
    expect(Buffer.compare(packed, await tools.decoders())).toBe(0)
  })
  it('编码表的包和装着的 pdf.js 是同一个版本。不一样时运行 pnpm cmaps', async () => {
    const folder = new URL('../node_modules/pdfjs-dist/cmaps/', import.meta.url)
    const packed = packMaps(readdirSync(folder).map((name) => [name, readFileSync(new URL(name, folder))]))
    expect(Buffer.compare(packed, await tools.maps())).toBe(0)
  })
})

describe('读不了的文件', () => {
  const good = typeset({ paragraphs: story(6) })
  const code = (pdf: FakePdf) => readPdf(makePdf(pdf), tools).catch((e: { code: string }) => e.code)
  it('要密码、不许复制、扫描件', async () => {
    expect(await code({ pages: good, password: 'rain' })).toBe('locked')
    expect(await code({ pages: good, noCopy: true })).toBe('drm')
    const scan = Array.from({ length: 4 }, (_, i) => ({ texts: [{ text: String(i + 1), x: 200, y: 560 }], pictures: [{ at: [0, 0, 420, 595] as Rect }] }))
    expect(await code({ pages: scan })).toBe('scan')
  })
  it('截断的能救就救，坏透了说文件坏了', async () => {
    const bytes = makePdf({ pages: good })
    // 少了最后的索引，pdf.js 会重新找一遍
    const { source } = await readPdf(bytes.slice(0, bytes.length - 60), tools)
    expect(texts(arrange(source, PDF_DEFAULTS).book)).toEqual(plain(story(6)))
    await expect(readPdf(bytes.slice(0, 40), tools)).rejects.toMatchObject({ code: 'broken' })
    await expect(readPdf(new TextEncoder().encode('%PDF-1.7\nnothing here'), tools)).rejects.toMatchObject({ code: 'broken' })
  })
  it('太大、页数太多', async () => {
    const bytes = makePdf({ pages: good })
    const limits = { file: 10_000_000, unpacked: 1, count: good.length - 1 }
    await expect(readPdf(bytes.slice(), { ...tools, limits })).rejects.toMatchObject({ code: 'tooBig' })
    await expect(readPdf(bytes.slice(), { ...tools, limits: { ...limits, file: 100 } })).rejects.toMatchObject({ code: 'tooBig' })
  })
  it('坏了一页、空了一页、有一页是乱码：别的照常读，报告是哪几页', async () => {
    const bare = typeset({ paragraphs: story(2), font: 'bare' }).slice(0, 1)
    const { book, report } = await read([...good, { texts: [], broken: true }, { texts: [] }, ...bare])
    expect(report).toMatchObject({ failed: [good.length + 1], blank: [good.length + 2], garbled: [good.length + 3] })
    expect(texts(book).slice(0, 6)).toEqual(plain(story(6)))
  })
  it('一页一页报进度', async () => {
    const seen: [number, number][] = []
    await readPdf(makePdf({ pages: good }), { ...tools, progress: (...now) => void seen.push(now) })
    expect(seen).toEqual(Array.from({ length: good.length + 1 }, (_, i) => [i, good.length]))
  })
})
