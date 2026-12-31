import { describe, expect, test } from 'vitest'
import { type Chapter, ImportProblem, type Manuscript, readBook, type TextBlock } from './index.ts'
import { type FakeBook, fakePng, filler, makeEpub } from './testing/make.ts'

const read = (book: FakeBook) => readBook(makeEpub(book))
const one = (body: string, more: Partial<FakeBook> = {}) => read({ pages: [body], ...more })
const texts = (c: Chapter | undefined) => (c?.blocks ?? []).filter((b): b is TextBlock => b.type === 'text')
const linesOf = (m: Manuscript) => m.chapters.flatMap((c) => texts(c).map((b) => b.text))
const outlineOf = (m: Manuscript) => m.chapters.map((c) => `${c.kind} ${c.title}`)
const shapeOf = (m: Manuscript) => m.chapters.flatMap((c) => c.blocks.map((b) => (b.type === 'text' ? b.text : b.type === 'image' ? `[${b.size} ${b.file}]` : '---')))
const rubyOf = (m: Manuscript) => m.chapters.flatMap((c) => texts(c).flatMap((b) => b.marks.filter((x) => x.type === 'ruby').map((x) => `${b.text.slice(...x.at)}(${x.value})`)))
const problem = (run: () => unknown) => {
  try {
    run()
  } catch (e) {
    return e instanceof ImportProblem ? e.code : e
  }
  return null
}

describe('章节', () => {
  test('一章分在几个文件里，按目录接起来，中间的插图留在原处', () => {
    const m = read({
      images: { 'a.png': fakePng(1000, 1400) },
      pages: [`<p>第一章　雨</p>${filler(20)}`, '<img src="a.png"/>', filler(1, '雨はやんだ。'), `<p>第二章　雪</p>${filler(20)}`],
      nav: [
        ['第一章　雨', 'p1.xhtml'],
        ['第二章　雪', 'p4.xhtml'],
      ],
    })

    expect(outlineOf(m)).toEqual(['body 第一章　雨', 'body 第二章　雪'])
    expect(shapeOf(m).slice(20, 23)).toEqual(['雨が降っていた。私は窓のそばで本を読んでいた。', '[page i001.png]', '雨はやんだ。'])
  })
  test('标题没有用标题标签时，按目录里的名字认出来', () => {
    const m = read({
      pages: [`<p><a><span class="b">①　はじまり</span></a></p>${filler(20)}`, `<p>②　つづき</p>${filler(20)}`],
      nav: [
        ['①　はじまり', 'p1.xhtml'],
        ['②　つづき', 'p2.xhtml'],
      ],
    })

    expect(m.chapters.map((c) => texts(c)[0]?.style)).toEqual(['heading', 'heading'])
    expect(texts(m.chapters[0])[0]?.marks).toEqual([])
  })
  test('整本书在一个文件里，按目录指的位置切开', () => {
    const m = one(`<h2 id="a">第一章</h2>${filler(20)}<div id="b"><h2>第二章</h2>${filler(20)}</div>`, {
      nav: [
        ['第一章', 'p1.xhtml#a'],
        ['第二章', 'p1.xhtml#b'],
      ],
    })

    expect(m.chapters.map((c) => texts(c)[0]?.text)).toEqual(['第一章', '第二章'])
  })
  test('目录的位置写在标题前面的空标签上', () => {
    const m = one(`<a id="a"/><h2>第一章</h2>${filler(20)}<p><a id="b"></a>第二章</p>${filler(20)}`, {
      nav: [
        ['第一章', 'p1.xhtml#a'],
        ['第二章', 'p1.xhtml#b'],
      ],
    })

    expect(m.chapters.map((c) => [texts(c)[0]?.text, texts(c).length])).toEqual([
      ['第一章', 21],
      ['第二章', 21],
    ])
  })
  test('EPUB 2 没有导航文件，用 NCX', () => {
    const m = read({
      pages: [filler(20), filler(20)],
      ncx: [
        ['一', 'p1.xhtml'],
        ['二', 'p2.xhtml'],
      ],
    })

    expect(m.outline).toBe('ncx')
    expect(outlineOf(m)).toEqual(['body 一', 'body 二'])
  })
  test('目录指向不存在的文件时，换一种找法', () => {
    const m = read({
      pages: [`<h1>序章</h1>${filler(20)}`, `<h1>第一章</h1>${filler(20)}`],
      nav: [
        ['x', 'gone.xhtml'],
        ['y', 'gone2.xhtml'],
      ],
    })

    expect(m.outline).toBe('headings')
    expect(outlineOf(m)).toEqual(['body 序章', 'body 第一章'])
  })
  test('目录只有封面和正文两条，不可靠，改用标题', () => {
    const m = read({
      pages: ['<p>表紙</p>', `<h2>第一章</h2>${filler(600)}`, `<h2>第二章</h2>${filler(600)}`],
      nav: [
        ['表紙', 'p1.xhtml'],
        ['本文', 'p2.xhtml'],
      ],
    })

    expect(m.outline).toBe('headings')
    expect(outlineOf(m)).toEqual(['front ', 'body 第一章', 'body 第二章'])
  })
  test('没有目录文件时，用正文里印的目录页', () => {
    const m = read({
      pages: ['<p>目次</p><p><a href="p2.xhtml">出会い</a></p><p><a href="p3.xhtml">別れ</a></p><p><a href="p4.xhtml">再会</a></p>', filler(20), filler(20), filler(20)],
    })

    expect(m.outline).toBe('printed')
    expect(outlineOf(m)).toEqual(['front ', 'body 出会い', 'body 別れ', 'body 再会'])
  })
  test('什么线索都没有时，认像标题的短行；再没有就一个文件一章', () => {
    expect(outlineOf(one(`<p>プロローグ</p>${filler(20)}<p>第一話　朝</p>${filler(20)}`))).toEqual(['body プロローグ', 'body 第一話　朝'])
    expect(read({ pages: [filler(20), filler(20)] }).outline).toBe('files')
  })
  test('两层目录都切开，更深的不切；只有部名的一页并进下一章', () => {
    const m = read({
      pages: ['<h1>第一部</h1>', `<h2>一</h2>${filler(20)}<h3 id="x">小节</h3>${filler(20)}`, `<h2>二</h2>${filler(20)}`],
      nav: [
        [
          '第一部',
          'p1.xhtml',
          [
            ['一', 'p2.xhtml', [['小节', 'p2.xhtml#x']]],
            ['二', 'p3.xhtml'],
          ],
        ],
      ],
    })

    expect(outlineOf(m)).toEqual(['body 第一部　一', 'body 二'])
    expect(
      texts(m.chapters[0])
        .filter((b) => b.style === 'heading')
        .map((b) => b.text),
    ).toEqual(['第一部', '一', '小节'])
  })
  test('封面、目录在前面，版权页在后面，后记算正文', () => {
    const m = read({
      pages: ['<p>書名</p>', '<p>目次</p>', `<p>第一章</p>${filler(20)}`, `<p>あとがき</p>${filler(3)}`, '<p>奥付</p><p>二〇二六年発行</p>'],
      nav: [
        ['表紙', 'p1.xhtml'],
        ['目次', 'p2.xhtml'],
        ['第一章', 'p3.xhtml'],
        ['あとがき', 'p4.xhtml'],
        ['奥付', 'p5.xhtml'],
      ],
    })

    expect(outlineOf(m)).toEqual(['front 表紙', 'front 目次', 'body 第一章', 'body あとがき', 'back 奥付'])
  })
  test('不在阅读顺序里的页放到最后，重复的页只算一次', () => {
    const m = read({
      pages: [{ body: '<p>注のページ。</p>', linear: false }, `<h1>第一章</h1>${filler(20)}`, `<h1>第二章</h1>${filler(20)}`],
      files: {},
    })

    expect(m.chapters.at(-1)).toMatchObject({ kind: 'back', blocks: [{ text: '注のページ。' }] })
    expect(m.tally.characters.read).toBe(m.tally.characters.source)
  })
  test('一句话被插图的那一页切成两半，接回去，图放到后面', () => {
    const m = read({
      images: { 'a.png': fakePng(1000, 1400) },
      pages: ['<p>　彼女は振り返って、静かに微笑んだまま窓の</p>', '<img src="a.png"/>', '<p>外を見ていた。</p><p>　雨だった。</p>'],
      nav: [['一', 'p1.xhtml']],
    })

    expect(shapeOf(m)).toEqual(['彼女は振り返って、静かに微笑んだまま窓の外を見ていた。', '[page i001.png]', '雨だった。'])
  })
  test('下一页另起一段时不接', () => {
    const m = read({ pages: ['<p>　彼女は振り返って静かに微笑んだまま</p>', '<p>「なに？」</p>'], nav: [['一', 'p1.xhtml']] })

    expect(linesOf(m)).toEqual(['彼女は振り返って静かに微笑んだまま', '「なに？」'])
  })
  test('英语的句子被切开，下一页是小写开头才接', () => {
    const m = read({ pages: ['<p>She looked out of the window and</p>', '<p>smiled at the rain.</p>'], nav: [['One', 'p1.xhtml']] })

    expect(linesOf(m)).toEqual(['She looked out of the window and smiled at the rain.'])
  })
})

describe('注音', () => {
  test.each([
    ['一个字一个注音', '<ruby>平<rt>ひら</rt></ruby><ruby>塚<rt>つか</rt></ruby>', ['平(ひら)', '塚(つか)']],
    ['一个标签里交替写', '<ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp>字<rt>じ</rt></ruby>', ['漢(かん)', '字(じ)']],
    ['先写完字再写注音', '<ruby><rb>漢</rb><rb>字</rb><rt>かん</rt><rt>じ</rt></ruby>', ['漢(かん)', '字(じ)']],
    ['两个字、两个注音', '<ruby>漢字<rt>かん</rt><rt>じ</rt></ruby>', ['漢(かん)', '字(じ)']],
    ['几个字共用一个', '<ruby><rb>風</rb><rb>精</rb><rt>シルフ</rt></ruby>', ['風精(シルフ)']],
    ['字包在别的标签里', '<ruby><span class="u">頰</span><rt>ほお</rt></ruby>', ['頰(ほお)']],
    ['两层注音取里面的', '<ruby><ruby>漢字<rt>かんじ</rt></ruby><rt>kanji</rt></ruby>', ['漢字(かんじ)']],
    ['第二层写在 rtc 里', '<ruby>漢字<rt>かんじ</rt><rtc><rt>kanji</rt></rtc></ruby>', ['漢字(かんじ)']],
    ['空的注音丢掉', '<ruby>見<rt>み</rt>る<rt></rt></ruby>', ['見(み)']],
    ['标签之间有换行和缩进', '<ruby>\n  漢\n  <rt>\n かん </rt>\n</ruby>', ['漢(かん)']],
  ])('%s', (_name, html, expected) => {
    const m = one(`<p>　その${html}は。</p>`)

    expect(rubyOf(m)).toEqual(expected)
    expect(m.tally.ruby.read).toBe(m.tally.ruby.source)
    expect(linesOf(m)[0]).toMatch(/^その.+は。$/)
  })
  test('用注音的位置印的着重点，算强调', () => {
    const block = texts(one('<p>これは<ruby>違<rt>・</rt></ruby><ruby>う<rt>・</rt></ruby>。</p>').chapters[0])[0]

    expect(block?.marks).toEqual([{ at: [3, 5], type: 'em' }])
  })
})

describe('文字', () => {
  test('源文件里的换行和缩进不进正文，段首的空格去掉', () => {
    const m = one('<p>\n   　雨が\n   降っていた。\n</p><p>It was\n  raining.</p>')

    expect(linesOf(m)).toEqual(['雨が降っていた。', 'It was raining.'])
    expect(texts(m.chapters[0]).map((b) => b.indented)).toEqual([true, false])
  })
  test('强调的位置不受前后空格影响，挨着的合成一条', () => {
    const block = texts(one('<p>He was <em>very</em> <b class="x">sure</b> of <i>it</i>.</p>').chapters[0])[0]

    expect(block?.marks.map((m) => block.text.slice(...m.at))).toEqual(['very', 'sure', 'it'])
  })
  test('DOCTYPE、&nbsp;、没关好的标签、<a/> 都能读', () => {
    const m = one('<p>A&nbsp;cat &amp; a dog.<p>Two<br>lines<a id="x"/> here. &mdash; <span/>End')

    expect(linesOf(m)).toEqual(['A\u00a0cat & a dog.', 'Two', 'lines here. — End'])
  })
  test('场景分隔：符号的一行、横线、连着两个空段落。省略号是正文', () => {
    const m = one('<p>一。</p><p>×　　×　　×</p><p>二。</p><hr/><p>三。</p><p><br/></p><p>四。</p><p><br/></p><p>　</p><p>五。</p><p>……</p><p>「…………」</p>')

    expect(shapeOf(m)).toEqual(['一。', '---', '二。', '---', '三。', '四。', '---', '五。', '……', '「…………」'])
    expect(m.tally.characters.read).toBe(m.tally.characters.source)
  })
  test('标题里的换行接成一行', () => {
    expect(linesOf(one('<h1>第一章<br/>出会い</h1><p>本文。</p>'))).toEqual(['第一章　出会い', '本文。'])
  })
  test('引用、诗、表格', () => {
    const m = one('<blockquote><p>手紙。</p></blockquote><div class="poem"><p>古池や<br/>蛙飛びこむ</p></div><table><tr><th>名前</th><td>雪</td></tr></table>')

    expect(texts(m.chapters[0]).map((b) => [b.style, b.text])).toEqual([
      ['quote', '手紙。'],
      ['verse', '古池や'],
      ['verse', '蛙飛びこむ'],
      ['body', '名前 雪'],
    ])
  })
  test('藏起来的内容、脚本和样式不读', () => {
    expect(linesOf(one('<p hidden="hidden">a</p><p style="display: none">b</p><script>c()</script><p>见。</p>'))).toEqual(['见。'])
  })
  test('拆成两个字符写的浊音合起来', () => {
    expect(linesOf(one('<p>か\u3099くせい。</p>'))).toEqual(['がくせい。'])
  })
  test('按文件里写的编码读', () => {
    const sjis = new Uint8Array([...new TextEncoder().encode('<?xml version="1.0" encoding="Shift_JIS"?><html><body><p>'), 0x89, 0x4a, 0x81, 0x42, ...new TextEncoder().encode('</p></body></html>')])

    expect(linesOf(read({ pages: [{ body: '', raw: sjis }] }))).toEqual(['雨。'])
  })
  test('注释：正文里只留记号，内容存好，注释本身不混进正文', () => {
    const m = one('<p>雪が降る<a epub:type="noteref" href="#n1">1</a>。</p><p>山<a href="p2.xhtml#n2"><sup>*2</sup></a>へ。</p><aside epub:type="footnote" id="n1"><p>1 冬の話。</p></aside>', {
      pages: ['<p>雪が降る<a epub:type="noteref" href="#n1">1</a>。</p><p>山<a href="p2.xhtml#n2"><sup>*2</sup></a>へ。</p><aside epub:type="footnote" id="n1"><p>1 冬の話。</p></aside>', '<p id="n2"><a href="p1.xhtml">*2</a> 富士山。↩</p>'],
    })

    expect(linesOf(m).slice(0, 2)).toEqual(['雪が降る。', '山へ。'])
    expect(
      texts(m.chapters[0])
        .flatMap((b) => b.marks)
        .slice(0, 2),
    ).toEqual([
      { at: [4, 4], type: 'note', value: '冬の話。' },
      { at: [1, 1], type: 'note', value: '富士山。' },
    ])
  })
})

describe('插图', () => {
  const images = { 'big.png': fakePng(1120, 1600), 'small.png': fakePng(120, 240), 'gaiji.png': fakePng(40, 40), 'wide.png': fakePng(800, 200) }
  test('整页的、单独的小图、夹在字里的，分开记', () => {
    const m = read({ images, pages: ['<p>一<img src="gaiji.png" alt="外字"/>二。</p><p><img src="small.png"/></p><p><img src="big.png"/></p>', '<img src="wide.png"/>'], nav: [['一', 'p1.xhtml']] })
    const [first] = texts(m.chapters[0])

    expect(first?.text).toBe('一\ufffc二。')
    expect(first?.marks).toEqual([{ at: [1, 2], type: 'image', value: 'i001.png' }])
    expect(shapeOf(m).slice(1)).toEqual(['[small i002.png]', '[page i003.png]', '[page i004.png]'])
    expect(m.tally.images).toEqual({ source: 4, read: 4 })
  })
  test('生僻字的图写明了是哪个字，就用那个字', () => {
    const m = one('<p>一<img src="gaiji.png" alt="驒"/>二。</p>', { images })

    expect(linesOf(m)).toEqual(['一驒二。'])
    expect(m.tally.characters.read).toBe(m.tally.characters.source)
  })
  test('大图和文字写在同一段里，拆开放', () => {
    expect(shapeOf(one('<p><img src="big.png"/>雨。</p><p>風。<img src="big.png"/></p>', { images }))).toEqual(['[page i001.png]', '雨。', '風。', '[page i001.png]'])
  })
  test('包在 SVG 里的图取出来，画在页面里的 SVG 存成图片', async () => {
    const m = one('<svg viewBox="0 0 10 10"><image xlink:href="big.png"/></svg><p>雨。</p><svg viewBox="0 0 400 500"><path d="M0 0"/></svg>', { images })

    expect(shapeOf(m)).toEqual(['[page i001.png]', '雨。', '[page i002.svg]'])
    expect(new TextDecoder().decode((await m.images[1]?.read()) ?? undefined)).toContain('xmlns="http://www.w3.org/2000/svg"')
  })
  test('找不到的图留一个空位，正文照常', () => {
    expect(shapeOf(one('<p>雨。</p><img src="gone.png"/><p>風。</p>'))).toEqual(['雨。', '[small ]', '風。'])
  })
  test('文件名大小写不同、有日文、写成 %20，都找得到', () => {
    const m = one('<img src="IMG%20一.PNG"/><p>雨。</p>', { files: { 'OPS/img 一.png': fakePng(500, 500) } })

    expect(shapeOf(m)[0]).toBe('[page i001.png]')
  })
  test('封面：清单里标的、写成文件名的、第一页的图', () => {
    const pages = ['<img src="big.png"/>', `<p>第一章</p>${filler(3)}`]

    expect(read({ images, pages, coverImage: 'small.png' }).images.find((i) => i.file.startsWith('i'))).toBeTruthy()
    const named = read({ images, pages, metadata: '<meta name="cover" content="small.png"/>' })
    expect(named.images.find((i) => i.file === named.cover)?.width).toBe(120)
    const first = read({ images, pages })
    expect(first.images.find((i) => i.file === first.cover)?.width).toBe(1120)
    expect(read({ pages: [filler(3)] }).cover).toBeNull()
  })
})

describe('书名和作者', () => {
  test('插画和翻译的人不算作者', () => {
    const m = one(filler(3), { metadata: '<meta refines="#a" property="role">aut</meta><dc:creator id="b">絵師</dc:creator><meta refines="#b" property="role">ill</meta>' })

    expect([m.title, m.authors, m.language]).toEqual(['测试书', ['某人'], 'ja'])
  })
})

describe('不能导入的', () => {
  const encrypted = (algorithm: string, uri: string) => `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#"><EncryptionMethod Algorithm="${algorithm}"/><CipherData><CipherReference URI="${uri}"/></CipherData></EncryptedData></encryption>`
  test('有版权保护的不能，只加密字体的可以', () => {
    const aes = 'http://www.w3.org/2001/04/xmlenc#aes128-cbc'

    expect(problem(() => one(filler(3), { files: { 'META-INF/encryption.xml': encrypted(aes, 'OPS/p1.xhtml') } }))).toBe('drm')
    expect(problem(() => one(filler(3), { files: { 'META-INF/encryption.xml': encrypted('http://www.idpf.org/2008/embedding', 'OPS/a.otf') } }))).toBeNull()
  })
  test('整本都是图片', () => {
    const images = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`${i}.png`, fakePng(1000, 1400)]))

    expect(problem(() => read({ images, pages: Object.keys(images).map((n) => `<img src="${n}"/>`) }))).toBe('pictures')
  })
  test('坏的压缩包、没有目录文件、空的书', () => {
    const good = makeEpub({ pages: [filler(3)] })

    expect(problem(() => readBook(good.slice(0, good.length / 2)))).toBe('broken')
    expect(problem(() => one('<p></p>'))).toBe('empty')
    expect(problem(() => one('x', { files: { 'OPS/book.opf': '<package/>' } }))).toBe('broken')
  })
  test('container.xml 丢了，也能找到清单', () => {
    expect(linesOf(one('<p>雨。</p>', { files: { 'META-INF/container.xml': '' } }))).toEqual(['雨。'])
  })
  test('别的格式', () => {
    expect(problem(() => readBook(new TextEncoder().encode('%PDF-1.7')))).toBe('format')
    expect(problem(() => readBook(new Uint8Array([0, 1, 2, 3])))).toBe('format')
  })
  test('太大的压缩包，看清单就停下，不解开', () => {
    const bytes = makeEpub({ pages: [filler(200)] })

    expect(problem(() => readBook(bytes, { file: 1e9, unpacked: 5000, count: 100 }))).toBe('tooBig')
    expect(problem(() => readBook(bytes, { file: 100, unpacked: 1e9, count: 100 }))).toBe('tooBig')
    expect(problem(() => readBook(bytes, { file: 1e9, unpacked: 1e9, count: 2 }))).toBe('tooBig')
  })
  test('路径里的 ../ 只在包里找，外面的网址不加载', () => {
    expect(shapeOf(one('<p>雨。</p><img src="../../../secret.png"/><img src="https://example.com/a.png"/>'))).toEqual(['雨。', '[small ]', '[small ]'])
  })
})
