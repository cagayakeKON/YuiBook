import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Block, Manuscript } from './index.ts'
import { PDF_DEFAULTS, type PdfOptions, type PdfReport } from './index.ts'
import { arrange, readPdf } from './pdf/index.ts'
import type { PdfPicture, PdfSource } from './pdf/types.ts'
import { type FakePdf, type FakePdfPage, type FakePicture, type FakeText, justify, makePdf, PAPER, typeset } from './testing/pdf.ts'

const part = (name: string) => async () => new Uint8Array(readFileSync(new URL(`./pdf/${name}.zip`, import.meta.url)))
const tools = { maps: part('cmaps'), decoders: part('decoders') }
const load = async (pdf: FakePdf | FakePdfPage[]) => (await readPdf(makePdf(Array.isArray(pdf) ? { pages: pdf } : pdf), tools)).source
async function read(pdf: FakePdf | FakePdfPage[], options: Partial<PdfOptions> = {}): Promise<{ book: Manuscript; report: PdfReport; source: PdfSource }> {
  const source = await load(pdf)
  return { ...arrange(source, { ...PDF_DEFAULTS, ...options }), source }
}
/** 正文按顺序写成一串：字照写，图写成【文件名】 */
const order = (book: Manuscript) => book.chapters.flatMap((c) => c.blocks).map((b: Block) => (b.type === 'text' ? b.text : b.type === 'image' ? `【${b.file}】` : '＊'))
const pictures = (source: PdfSource) => source.pages.flatMap((p, n) => (p.pictures ?? []).map((it): PdfPicture & { page: number } => ({ ...it, page: n + 1 })))
const whole = ({ tally }: Manuscript) => {
  expect(tally.characters.read).toBe(tally.characters.source)
  expect(tally.ruby.read).toBe(tally.ruby.source)
}
const FULL: FakePicture['at'] = [0, 0, ...PAPER]
const lines = (list: string[], more: Partial<FakeText> = {}, x = 60, y = 70, pitch = 14): FakeText[] => list.map((text, i) => ({ text, x, y: y + i * pitch, ...more }))
const down = (list: string[], x = 350, y = 70, pitch = 18): FakeText[] => list.map((text, i) => ({ text, x: x - i * pitch, y, font: 'down' }))

const HEAD = ['It was raining when the train left the small station, and nobody in', 'the carriage seemed to notice. The old man by the window sat still and']
const TAIL = ['then slowly closed the book which he had been holding on his knees', 'as though it were a sleeping cat. Nobody said anything to him.']
/** 一页 24 行英语，最后一行停在半句话 */
const half = (head: string[]) => justify([...Array.from({ length: 22 }, (_, i) => HEAD[i % 2] as string), ...head], { y: 60, width: 320, last: true })
const rest = justify(TAIL, { y: 60, width: 320 })
const JAPAN = Array.from({ length: 12 }, () => '雨は朝から降り続いていた駅までの道は思ったより')

// Node 里没有画布。这里只看找得对不对、排得对不对，画出来的样子在浏览器里测
beforeEach(() => vi.stubGlobal('OffscreenCanvas', class {}))
afterEach(() => vi.unstubAllGlobals())

describe('中间缺了东西，前后不接成一段', () => {
  const joined = (book: Manuscript) => order(book).some((t) => /sat still and then slowly/.test(t))
  it.each<[string, FakePdfPage[], Partial<PdfReport>]>([
    ['打不开的一页', [{ texts: [], broken: true }], { failed: [2] }],
    ['只有图的一页', [{ texts: [], pictures: [{ at: FULL }] }], { pictured: [2], blank: [] }],
    ['空白的一页', [{ texts: [] }], { blank: [2] }],
    ['整页是乱码的一页', [{ texts: Array.from({ length: 10 }, (_, i) => ({ text: '雨は朝から降り続いていた駅までの道', x: 60, y: 70 + i * 18, font: 'bare' as const })) }], { garbled: [2] }],
    [
      '连着两页都打不开',
      [
        { texts: [], broken: true },
        { texts: [], broken: true },
      ],
      { failed: [2, 3] },
    ],
  ])('%s', async (_, between, expected) => {
    const { book, report } = await read([{ texts: half(HEAD) }, ...between, { texts: rest }])
    expect(joined(book)).toBe(false)
    expect(order(book).at(-1)).toMatch(/^then slowly/)
    expect(report).toMatchObject(expected)
    // 记下的还是文件里的页码
    const last = book.chapters.at(-1)?.blocks.at(-1)
    expect(last).toMatchObject({ type: 'text', page: between.length + 2 })
  })
  it('去掉页码以后什么都不剩的一页', async () => {
    const pages = [half(HEAD), [], rest, half(HEAD)].map((texts, i) => ({ texts: [...texts, { text: String(i + 1), x: 200, y: 560 }] }))
    const { book } = await read(pages)
    expect(joined(book)).toBe(false)
    whole(book)
  })
  it('紧挨着的两页照样接上', async () => {
    const { book } = await read([{ texts: half(HEAD) }, { texts: rest }])
    expect(joined(book)).toBe(true)
    whole(book)
  })
  it('同一页里，图插在半句话中间，前后也不接', async () => {
    const { book } = await read([{ texts: [...justify(HEAD, { y: 60, width: 320, last: true }), ...justify(TAIL, { y: 300, width: 320 })], pictures: [{ at: [100, 110, 200, 170] }] }, { texts: half(HEAD) }])
    expect(joined(book)).toBe(false)
    expect(
      order(book)
        .slice(0, 3)
        .map((t) => t.slice(0, 6)),
    ).toEqual(['It was', '【p0001', 'then s'])
  })
})

describe('字很少的 PDF', () => {
  it('一页一句也能导入，提醒可能不全', async () => {
    const { book, report } = await read(['One.', 'Two.', 'Three.'].map((text) => ({ texts: [{ text, x: 60, y: 70 }] })))
    expect(order(book)).toEqual(['One.', 'Two.', 'Three.'])
    expect(report.sparse).toBe(true)
  })
  it('绘本：每页一张图、一句话，图和字都留着，按页排', async () => {
    const say = ['雨が降った。', '猫が来た。', '駅で待った。', '夜になった。', '雪に変わった。', '家へ帰った。']
    const { book, report } = await read(say.map((text) => ({ texts: [{ text, x: 100, y: 500 }], pictures: [{ at: [60, 60, 300, 400] }] })))
    expect(order(book)).toEqual(say.flatMap((text, i) => [`【p000${i + 1}-1.jpg】`, text]))
    expect(report.pictured).toEqual([])
    whole(book)
  })
  const scan = (texts: (n: number) => FakeText[], count = 6): FakePdfPage[] => Array.from({ length: count }, (_, n) => ({ texts: texts(n + 1), pictures: [{ at: FULL }] }))
  it.each<[string, FakePdfPage[]]>([
    ['什么字都没有', scan(() => [])],
    ['只有页码', scan((n) => [{ text: `- ${n} -`, x: 200, y: 560 }])],
    ['每页都盖着扫描软件的一句话', scan((n) => [{ text: `Scanned by SomeApp ${n}`, x: 100, y: 570, size: 7 }])],
    ['只有封面上几个字', [{ texts: [{ text: '雨の駅', x: 60, y: 70 }] }, ...scan(() => [], 8)]],
    ['全是空白页', [{ texts: [] }, { texts: [] }, { texts: [] }]],
    ['空白页上只有页码', [1, 2, 3].map((n) => ({ texts: [{ text: String(n), x: 200, y: 560 }] }))],
  ])('扫描件不导入：%s', async (_, pages) => {
    await expect(load(pages)).rejects.toMatchObject({ code: 'scan' })
  })
  it('识别过的扫描件读得到字，扫描的底图不当插图', async () => {
    const pages = typeset({ paragraphs: Array.from({ length: 30 }, (_, i) => `\u3000${i}番目の駅で雨は朝から降り続いていた。駅までの道は思ったより長く、靴の底に水がしみてきた。`) })
    const hidden = pages.map((p) => ({ texts: p.texts.map((t) => ({ ...t, hidden: true })), pictures: [{ at: FULL }] }))
    const under = pages.map((p) => ({ ...p, pictures: [{ at: FULL, over: true }] }))
    for (const scanned of [hidden, under]) {
      const { book, source } = await read(scanned)
      expect(pictures(source)).toEqual([])
      expect(order(book)).toHaveLength(30)
    }
  })
})

describe('找出插图', () => {
  const page = (...list: FakePicture[]): FakePdfPage => ({ texts: lines(Array.from({ length: 6 }, () => '雨は朝から降り続いていた駅まで')), pictures: list })
  const found = async (...pages: FakePdfPage[]) => pictures(await load(pages))
  it('记下位置和原图的大小，太大的缩到看得清为止', async () => {
    const [a, b] = await found(page({ at: [60, 200, 240, 320], pixels: [480, 640] }, { at: [320, 200, 90, 120], pixels: [48, 64] }))
    expect(a).toMatchObject({ page: 1, file: 'p0001-1.jpg', width: 480, height: 640, whole: false, labels: false })
    expect([a?.x, a?.y, a?.w, a?.h].map((n) => Math.round(n ?? 0))).toEqual([60, 200, 240, 320])
    expect(b?.file).toBe('p0001-2.jpg')
    const [huge] = await found({ texts: lines(['雨は朝から降り続いていた。']) }, { texts: [], pictures: [{ at: FULL, pixels: [2800, 3967] }] })
    expect(Math.max(huge?.width ?? 0, huge?.height ?? 0)).toBe(2400)
    expect(huge?.whole).toBe(true)
  })
  it('只露出一块的、套了一层画的、页面转过的，位置都对', async () => {
    const at = (p: PdfPicture | undefined) => [p?.x, p?.y, p?.w, p?.h].map((n) => Math.round(n ?? 0))
    const [clipped] = await found(page({ at: [0, 150, 420, 445], clip: [80, 220, 200, 150] }))
    expect(at(clipped)).toEqual([80, 220, 200, 150])
    const [nested] = await found(page({ at: [80, 220, 200, 150], nested: true }))
    expect(at(nested)).toEqual([80, 220, 200, 150])
    // 横着放的一页：字转了 90 度，图跟着转
    const [turned] = await found({ texts: Array.from({ length: 6 }, (_, i) => ({ text: '雨は朝から降り続いていた駅まで', x: 380 - i * 18, y: 60, turn: 90 })), pictures: [{ at: [60, 100, 150, 200] }] })
    expect(at(turned)).toEqual([100, 210, 200, 150])
  })
  it('切成几条的拼回一张，隔开的还是两张', async () => {
    const strips = Array.from({ length: 8 }, (_, i): FakePicture => ({ at: [80, 200 + i * 30, 240, 30], pixels: [240, 30] }))
    expect(await found(page(...strips))).toMatchObject([{ width: 240, height: 240 }])
    expect(await found(page({ at: [60, 200, 140, 200] }, { at: [220, 200, 140, 200] }))).toHaveLength(2)
  })
  it('反复出现的花边和底图、横线、夹在字里的小图、底色都不算；一次的整页图算', async () => {
    const same = (at: FakePicture['at']) => page({ at, name: 'flower' })
    expect(await found(...Array.from({ length: 4 }, () => same([150, 480, 100, 80])))).toEqual([])
    // 每一页的底图是同一张
    expect(await found(...Array.from({ length: 4 }, () => same(FULL)))).toEqual([])
    // 软件把同一个标志存了好多份
    expect(await found(...Array.from({ length: 4 }, () => page({ at: [150, 480, 100, 80] })))).toEqual([])
    expect(await found(page({ at: [60, 300, 300, 8], pixels: [600, 16] }, { at: [200, 72, 10, 10], pixels: [64, 64] }, { at: [60, 320, 200, 200], pixels: [2, 2] }))).toEqual([])
    // 两张不同的整页插图位置一样，都要留
    const plate = { texts: [], pictures: [{ at: FULL }] }
    expect(await found(page(), plate, plate, plate, plate)).toHaveLength(4)
  })
  it('少见的格式解得开，坏的图留一个空位', async () => {
    expect(await found(page({ at: [60, 200, 120, 160], kind: 'jpx' }, { at: [220, 200, 120, 160], kind: 'fax' }))).toMatchObject([{ file: 'p0001-1.jpg' }, { file: 'p0001-2.jpg' }])
    const { book } = await read([page({ at: [60, 200, 120, 160], kind: 'bad' })])
    expect(order(book)).toContain('【】')
    expect(book.images).toEqual([])
    expect(book.tally.images).toEqual({ source: 1, read: 0 })
  })
  it('没有联网拿不到解码器时，图先留着，等联网再画，不当成坏图', async () => {
    const decoders = async () => {
      throw new TypeError('Failed to fetch')
    }
    const { source } = await readPdf(makePdf({ pages: [page({ at: [60, 200, 120, 160], kind: 'jpx' })] }), { ...tools, decoders })
    expect(pictures(source)).toMatchObject([{ file: 'p0001-1.jpg' }])
  })
  it('没有图片的书不去取解码器，也不一直开着文件', async () => {
    const decoders = vi.fn(tools.decoders)
    const { source } = await readPdf(makePdf({ pages: [page()] }), { ...tools, decoders })
    expect(decoders).not.toHaveBeenCalled()
    expect(source.draw).toBeUndefined()
  })
  it('整页用线条画的插图也留着', async () => {
    const [only] = await found(page(), { texts: [], sketch: [60, 80, 300, 400] }, page())
    expect(only).toMatchObject({ page: 2, whole: true })
  })
  it('图里的小字跟着图走，不再写进正文；大字的标题留在正文', async () => {
    const words = lines(Array.from({ length: 8 }, () => '雨は朝から降り続いていた駅まで'))
    const { book, source } = await read([{ texts: [...words, { text: '北口', x: 120, y: 330, size: 7 }, { text: '南口', x: 200, y: 400, size: 7 }], pictures: [{ at: [80, 300, 240, 200] }] }])
    expect(pictures(source)).toMatchObject([{ labels: true }])
    expect(order(book).join()).not.toMatch(/北口|南口/)
    whole(book)
    const title = await read([{ texts: [...words, { text: '第一章', x: 150, y: 330, size: 18 }], pictures: [{ at: [80, 300, 240, 200] }] }])
    expect(pictures(title.source)).toMatchObject([{ labels: false }])
    expect(order(title.book)).toContain('第一章')
  })
})

describe('图放在该读到的地方', () => {
  it('横排：两段中间', async () => {
    const { book } = await read([{ texts: [...lines(['雨は朝から降り続いていた。']), ...lines(['猫が一匹いた。'], {}, 60, 400)], pictures: [{ at: [60, 120, 240, 240] }] }, { texts: lines(Array.from({ length: 10 }, () => '駅までの道は思ったより長く靴の底に水が')) }])
    expect(order(book).slice(0, 3)).toEqual(['雨は朝から降り続いていた。', '【p0001-1.jpg】', '猫が一匹いた。'])
    // 点按图片放大时要知道大小
    expect(book.images).toMatchObject([{ file: 'p0001-1.jpg', type: 'image/jpeg', width: 240, height: 240 }])
  })
  it('竖排：右边的先读，图在左边就排在后面；上下并排的几张从上往下', async () => {
    const { book } = await read([{ texts: [...down(['雨は朝から降り続いていた。'], 350), ...down(['猫が一匹いた。'], 100)], pictures: [{ at: [130, 70, 190, 200] }, { at: [130, 300, 190, 200] }] }, { texts: down(JAPAN) }], { direction: 'vertical' })
    expect(order(book).slice(0, 4)).toEqual(['雨は朝から降り続いていた。', '【p0001-1.jpg】', '【p0001-2.jpg】', '猫が一匹いた。'])
  })
  it('双栏：在哪一栏就跟着哪一栏；横跨两栏的把上下分开', async () => {
    const column = (name: string, x: number, y: number, n: number) =>
      lines(
        Array.from({ length: n }, (_, i) => `${name}${i}雨は朝から降り続い。`),
        {},
        x,
        y,
        16,
      )
    const both = { texts: [...column('左', 50, 70, 28), ...column('右', 230, 70, 28)] }
    const inside = { texts: [...column('左', 50, 70, 8), ...column('左下', 50, 400, 8), ...column('右', 230, 70, 28)], pictures: [{ at: [50, 210, 140, 180] as FakePicture['at'] }] }
    const wide = { texts: [...column('左', 50, 70, 8), ...column('右', 230, 70, 8), ...column('左下', 50, 400, 8), ...column('右下', 230, 400, 8)], pictures: [{ at: [50, 210, 320, 180] as FakePicture['at'] }] }
    const at = (list: string[], text: string) => list.findIndex((t) => t.startsWith(text))
    const a = order((await read([both, inside, both, both])).book)
    const image = a.findIndex((t) => t.startsWith('【'))
    expect(a[image - 1]).toMatch(/^左0.*左7/)
    expect(a[image + 1]).toMatch(/^左下0/)
    const b = order((await read([wide, both, both, both])).book)
    const cut = b.findIndex((t) => t.startsWith('【'))
    expect(b[cut - 1]).toMatch(/^右0.*右7/)
    expect(b[cut + 1]).toMatch(/^左下0/)
    expect(at(b, '右下0')).toBeGreaterThan(cut)
  })
  it('整页的插图在前后两页中间，也不改变别页的章节', async () => {
    const { book, report } = await read([...typeset({ paragraphs: [{ heading: '第一章　朝' }, '\u3000雨が降った。'] }), { texts: [], pictures: [{ at: FULL }] }, ...typeset({ paragraphs: [{ heading: '第二章　夜' }, '\u3000猫がいた。'] })])
    expect(book.chapters.map((c) => c.title)).toEqual(['第一章　朝', '第二章　夜'])
    expect(order(book)).toEqual(['第一章　朝', '雨が降った。', '【p0002-1.jpg】', '第二章　夜', '猫がいた。'])
    expect(report.pictured).toEqual([2])
    expect(book.chapters[0]?.blocks.at(-1)).toMatchObject({ type: 'image', size: 'page' })
  })
  it('竖排书里横着印的图注，跟在图的后面', async () => {
    const { book } = await read([{ texts: [...down(JAPAN.slice(0, 6), 350), { text: '雨の日の駅前', x: 80, y: 285, size: 8, font: 'across' }], pictures: [{ at: [60, 70, 150, 200] }] }, { texts: down(JAPAN) }])
    const list = order(book)
    expect(list[list.indexOf('【p0001-1.jpg】') + 1]).toBe('雨の日の駅前')
  })
  it('字绕着图排的时候，一段话不被切开', async () => {
    const wrap = [...lines(['雨は朝から降り続いていた駅までの道は思ったより長く'], {}, 60, 70), ...lines(['靴の底に水がしみてきた店の', '主人は黙ってうなずき奥の戸', 'を開けた灯りの消えた町は'], {}, 60, 84), ...lines(['まるで別の場所のように見えたやがて列車はゆっくりと'], {}, 60, 126)]
    const { book } = await read([{ texts: wrap, pictures: [{ at: [200, 84, 110, 40] }] }, { texts: lines(Array.from({ length: 20 }, () => '雨は朝から降り続いていた駅までの道は思ったより長く')) }])
    const list = order(book)
    expect(list.join('').includes('長く靴の底に水がしみてきた店の主人は黙ってうなずき奥の戸を開けた灯りの消えた町はまるで別の場所')).toBe(true)
    expect(list.filter((t) => t.startsWith('【'))).toHaveLength(1)
  })
  it('图的下边空着一点，刚过图边的那一行还是窄的，也接得上', async () => {
    const rows = [...HEAD, ...TAIL, ...HEAD, ...TAIL].join(' ').split(' ')
    // 前六行在图的左边，只有一半宽
    const wrap: string[] = []
    while (rows.length) {
      const most = wrap.length < 6 ? 30 : 62
      let line = ''
      while (rows.length && `${line} ${rows[0]}`.length <= most) line = `${line} ${rows.shift()}`.trim()
      wrap.push(line)
    }
    const texts = [...justify(wrap.slice(0, 6), { y: 60, width: 160, last: true }), ...justify(wrap.slice(6), { y: 144, width: 320 })]
    const { book } = await read([{ texts, pictures: [{ at: [220, 58, 150, 72] }] }, { texts: half(HEAD) }])
    expect(order(book).filter((t) => t.startsWith('It was') || t.startsWith('【'))).toHaveLength(3)
  })
  it('换了方向、留下页眉、不合并换行，图一张不多一张不少', async () => {
    const source = await load([...typeset({ paragraphs: ['\u3000雨が降った。', '\u3000猫がいた。'], vertical: true }), { texts: [], pictures: [{ at: FULL }] }, { texts: down(JAPAN), pictures: [{ at: [60, 300, 70, 200] }] }])
    for (const direction of ['auto', 'horizontal', 'vertical'] as const)
      for (const reflow of [true, false]) {
        const { book } = arrange(source, { direction, margins: reflow, reflow })
        expect(order(book).filter((t) => t.startsWith('【'))).toEqual(['【p0002-1.jpg】', '【p0003-1.jpg】'])
      }
  })
})
