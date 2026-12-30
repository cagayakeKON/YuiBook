import { drawing, filler, makeEpub } from '@yuibook/importer/testing'

/** 现做的一本小书：彩页、三章、注音、整页的插图。书号由文件的内容决定，要两本不同的就换一个书名 */
export const rain = (title = '雨の本'): Uint8Array =>
  makeEpub({
    title,
    author: '某人',
    nav: [
      ['一　雪の朝', 'p2.xhtml'],
      ['二　雨の夜', 'p3.xhtml'],
      ['三　猫', 'p4.xhtml'],
    ],
    images: { 'cover.svg': drawing(800, 1200, '#4a6'), 'art.svg': drawing(800, 1200, '#a64') },
    coverImage: 'cover.svg',
    pages: ['<div><img src="cover.svg"/></div>', `<h2>一　雪の朝</h2><p>　<ruby>平塚<rt>ひらつか</rt></ruby>先生が雪を見た。</p>${filler(40)}`, `<h2>二　雨の夜</h2><div><img src="art.svg" alt="雨の絵"/></div>${filler(40)}`, `<h2>三　猫</h2>${filler(40)}<p>　猫が一匹いた。</p>`],
  })
/** 三章，每一句都不一样。用来数有没有哪一句问了两次 */
export const counted = (): Uint8Array => {
  const lines = (from: number) => Array.from({ length: 48 }, (_, i) => `<p>　${from + i}番目の駅で、旅人は静かに雨を見ていた。</p>`).join('')
  return makeEpub({
    title: '駅の本',
    author: '某人',
    nav: [
      ['一　朝', 'p1.xhtml'],
      ['二　昼', 'p2.xhtml'],
      ['三　夜', 'p3.xhtml'],
    ],
    images: {},
    pages: [`<h2>一　朝</h2>${lines(100)}`, `<h2>二　昼</h2>${lines(200)}`, `<h2>三　夜</h2>${lines(300)}`],
  })
}
/** 图里没有句子的几种地方：正文前面单独一章的彩页；第一章开头的两张图；夹在两章之间、只有图的一章 */
export const pictureBook = (): Uint8Array =>
  makeEpub({
    title: '絵の本',
    author: '某人',
    nav: [
      ['一　朝', 'p2.xhtml'],
      ['第二章', 'p3.xhtml'],
      ['三　夜', 'p4.xhtml'],
    ],
    images: { 'art.svg': drawing(800, 1200, '#a64'), 'two.svg': drawing(800, 1200, '#46a') },
    pages: ['<div><img src="art.svg"/></div>', `<div><img src="art.svg"/></div><div><img src="two.svg"/></div><h2>一　朝</h2>${filler(40)}`, '<div><img src="two.svg"/></div>', `<h2>三　夜</h2>${filler(40)}`],
  })
/** 只有一章，很长，每段长短不一样，中间夹着一张图。用来看打开时画多少、动不动 */
export const longBook = (): Uint8Array => {
  const paragraph = (n: number) => `<p>\u3000${`<ruby>雨<rt>あめ</rt></ruby>が降っていた。私は窓のそばで本を${n}冊読んでいた。`.repeat((n % 4) + 1)}</p>`
  const some = (from: number, count: number) => Array.from({ length: count }, (_, i) => paragraph(from + i)).join('')
  return makeEpub({ title: '長い雨', author: '某人', nav: [['一　長い雨', 'p1.xhtml']], images: { 'art.svg': drawing(800, 1200, '#a64') }, pages: [`<h2>一　長い雨</h2>${some(1, 45)}<div><img src="art.svg" alt="雨の絵"/></div>${some(46, 45)}`] })
}

/** 固定语料句库：含注音、对话与长短句交替，保证分句结果稳定且不触发短对话合并波动 */
const CORPUS_LINES = [
  '<ruby>雨音<rt>あまおと</rt></ruby>が<ruby>硝子窓<rt>がらすまど</rt></ruby>を静かに叩き、午後の部屋へ淡い影を落としていた。',
  '机の上には読みかけの<ruby>文庫本<rt>ぶんこぼん</rt></ruby>と冷めた紅茶の茶碗が並んでいる。',
  '「この章の続きを、今夜のうちに最後まで読んでしまおう」と私は小さく呟いた。',
  '<ruby>栞<rt>しおり</rt></ruby>を挟んだ頁を開くと、昨日たどった<ruby>記憶<rt>きおく</rt></ruby>が言葉と一緒に蘇ってくる。',
  '廊下の向こうから時計の振り子が規則正しく刻む音が聞こえ、時間がゆっくり流れた。',
  '<ruby>駅舎<rt>えきしゃ</rt></ruby>の屋根を濡らす霧雨の中で、赤い傘を差した通行人が足早に通り過ぎる。',
  '「次の列車が到着するまで、まだ十五分ほど余裕がありますよ」と駅員が丁寧に答えた。',
  '手帳の余白に書き留めた短い<ruby>感想<rt>かんそう</rt></ruby>を見返すと、季節の移り変わりまで思い出せる。',
  '古い<ruby>図書館<rt>としょかん</rt></ruby>の書棚には、背表紙の褪せた小説が何列にもわたって並んでいた。',
  '風が<ruby>木立<rt>こだち</rt></ruby>を揺らすたび、濡れた葉先から落ちた雫が石畳に小さな輪を描く。',
] as const

/** 生成固定 150 句的一个单元（1 标题句 + 149 正文句），用于长章组与短章组严格对齐 */
function buildCorpusUnit(unit: number, headingTag: 'h2' | 'h3', withImage: string | null): string {
  const title = `第${unit + 1}節　雨と記憶の記録`
  const parts: string[] = [`<${headingTag}>${title}</${headingTag}>`]
  let emitted = 0
  let pIndex = 0
  let midPlaced = false
  while (emitted < 149) {
    if (!midPlaced && emitted >= 75) {
      midPlaced = true
      if (withImage) parts.push(`<div><img src="${withImage}" alt="挿絵${unit + 1}"/></div>`)
      else parts.push('<hr/>')
    }
    const want = Math.min(149 - emitted, (pIndex % 4) + 1)
    let text = ''
    for (let k = 0; k < want; k++) {
      const idx = unit * 149 + emitted
      const base = CORPUS_LINES[(idx + pIndex) % CORPUS_LINES.length] as string
      // 每句带唯一编号片段，既保持真实日语结构，又便于精准校对与搜索定位
      text += base.replace('。', `（記録${idx + 1}）。`)
      emitted++
    }
    parts.push(`<p>\u3000${text}</p>`)
    pIndex++
  }
  return parts.join('')
}

/**
 * 成对 12,000 句对照样本（遵循每章 1,500 句上限）：
 * - shortChapters：80 章 × 150 句（含标题）= 12,000 句，8 张插图
 * - longChapters：8 章 × 1,500 句（含标题）= 12,000 句，8 张插图
 * 同一份正文语料，第一章首屏、第 5 单元插图与各目标位置完全对齐。
 */
export function pairedBooks(): { shortChapters: Uint8Array; longChapters: Uint8Array } {
  const images: Record<string, Uint8Array> = { 'cover.svg': drawing(800, 1200, '#3a5d7c') }
  for (let g = 0; g < 8; g++) images[`art-${g + 1}.svg`] = drawing(800, 1200, g % 2 ? '#8a5a44' : '#4a6b5c')

  const shortNav: [string, string][] = []
  const shortPages: string[] = []
  for (let u = 0; u < 80; u++) {
    const img = u % 10 === 5 ? `art-${Math.floor(u / 10) + 1}.svg` : null
    shortNav.push([`第${u + 1}節`, `p${u + 1}.xhtml`])
    shortPages.push(buildCorpusUnit(u, 'h2', img))
  }

  const longNav: [string, string][] = []
  const longPages: string[] = []
  for (let g = 0; g < 8; g++) {
    const chunks: string[] = []
    for (let k = 0; k < 10; k++) {
      const u = g * 10 + k
      const img = k === 5 ? `art-${g + 1}.svg` : null
      chunks.push(buildCorpusUnit(u, k === 0 ? 'h2' : 'h3', img))
    }
    longNav.push([`第${g + 1}章`, `p${g + 1}.xhtml`])
    longPages.push(chunks.join(''))
  }

  return {
    shortChapters: makeEpub({ title: '長編対照・短章', author: '検証著者', coverImage: 'cover.svg', images, nav: shortNav, pages: shortPages }),
    longChapters: makeEpub({ title: '長編対照・長章', author: '検証著者', coverImage: 'cover.svg', images, nav: longNav, pages: longPages }),
  }
}

/** 英语的句子：长短、标点、连字符、缩写都有 */
const ENGLISH_LINES = [
  'The rain had been falling since early morning, tapping softly against the tall windows of the reading room.',
  'She set the half-finished letter aside and listened.',
  '“We shall finish this chapter tonight,” he said, “even if the lamp burns out before we do.”',
  'Somewhere beyond the old station a train whistled twice, then slipped quietly into the well-worn valley.',
  'Nobody answered.',
  'He turned the page, found the pressed flower she had left there years ago, and could not remember a single word of what he had just read.',
  'The keeper of the library, a careful and rather absent-minded man, counted the returned volumes for the third time.',
  'It wasn’t the storm that kept them awake; it was the silence that followed it.',
] as const
/** 把一句里的词隔一个标上注音。数字和标点不标 */
const annotated = (text: string, reading: (word: string) => string) => text.replace(/[A-Za-z’]{4,}/g, (w, at: number) => (at % 2 ? w : `<ruby>${w}<rt>${reading(w)}</rt></ruby>`))
/**
 * 两章，每章 1,500 句（标题算一句），中间各有一张图。
 * ruby 是密集注音：几乎每个词都标；不要注音时，把样句里原有的也去掉，正文的字一样。
 */
export function denseBook({ lang, ruby }: { lang: 'ja' | 'en'; ruby: boolean }): Uint8Array {
  const plain = (html: string) => html.replace(/<rt>.*?<\/rt>/g, '').replace(/<\/?ruby>/g, '')
  const kana = (html: string) => plain(html).replace(/[\u4e00-\u9fff]{1,2}/g, (w) => `<ruby>${w}<rt>${'かなよみ'.slice(0, w.length + 1)}</rt></ruby>`)
  const sentence = (n: number): string => {
    if (lang === 'en') {
      const line = `${(ENGLISH_LINES[(n * 5 + (n >> 3)) % ENGLISH_LINES.length] as string).replace(/([.”;]+)$/, ` (note ${n})$1`)} `
      return ruby ? annotated(line, (w) => w.slice(0, 3).toLowerCase()) : line
    }
    const line = (CORPUS_LINES[(n * 3 + (n >> 3)) % CORPUS_LINES.length] as string).replace('。', `（記録${n}）。`)
    return ruby ? kana(line) : plain(line)
  }
  const page = (chapter: number): string => {
    const parts = [`<h2>${lang === 'en' ? `Chapter ${chapter + 1}` : `第${chapter + 1}章`}</h2>`]
    for (let done = 0, p = 0; done < 1499; p++) {
      if (p === 150) parts.push('<div><img src="art.svg" alt="art"/></div>')
      const take = Math.min(1499 - done, (p % 5) + 1)
      parts.push(`<p>${lang === 'ja' ? '\u3000' : ''}${Array.from({ length: take }, (_, k) => sentence(chapter * 1499 + done + k + 1)).join('')}</p>`)
      done += take
    }
    return parts.join('')
  }
  const names = [0, 1].map((n) => (lang === 'en' ? `Chapter ${n + 1}` : `第${n + 1}章`))
  return makeEpub({ title: lang === 'en' ? 'The Long Rain' : '長い雨の記録', author: '検証著者', images: { 'art.svg': drawing(800, 1200, '#4a6b5c') }, nav: names.map((name, n): [string, string] => [name, `p${n + 1}.xhtml`]), pages: [page(0), page(1)] })
}

/**
 * 三章：头尾两章很短，中间一章很长（六十多份），用来从中间打开、往前往后一直翻。
 * 中间一章里有整页的图、小图、密集注音、对话，还有一段占好几页的长段落，和一句自己就占一页多的长句。每句都有编号。
 */
export function resumeBook(): Uint8Array {
  let n = 0
  const line = (): string => (CORPUS_LINES[(n * 7) % CORPUS_LINES.length] as string).replace('。', `（記録${++n}）。`)
  const paragraph = (count: number): string => `<p>\u3000${Array.from({ length: count }, line).join('')}</p>`
  const some = (count: number): string => Array.from({ length: count }, (_, i) => paragraph((i % 4) + 1)).join('')
  const picture = (file: string) => `<div><img src="${file}" alt="挿絵"/></div>`
  const endless = `<p>\u3000${'雨の音を聞きながら、古い手帳の頁をめくり、'.repeat(70)}やがて夜が明けた（長文）。</p>`
  const middle = [some(60), picture('art.svg'), some(60), paragraph(60), some(40), endless, some(40), picture('small.svg'), some(40), picture('art.svg'), picture('art.svg'), some(60)].join('')
  return makeEpub({
    title: '雨の長編',
    author: '某人',
    images: { 'art.svg': drawing(800, 1200, '#a64'), 'small.svg': drawing(300, 200, '#46a') },
    nav: [
      ['一　はじまり', 'p1.xhtml'],
      ['二　長い雨', 'p2.xhtml'],
      ['三　おわり', 'p3.xhtml'],
    ],
    pages: [`<h2>一　はじまり</h2>${filler(12)}`, `<h2>二　長い雨</h2>${middle}`, `<h2>三　おわり</h2>${filler(12)}`],
  })
}

/** 1,501 句拆章边界样本：验证正式导入 1,500 句上限拆章前后的翻页、进度与书签 */
export function splitBoundaryBook(): Uint8Array {
  const chunks: string[] = ['<h2>境界の一章</h2>']
  for (let i = 0; i < 1500; i += 3) {
    if (i === 750) chunks.push('<hr/>')
    const lines = [0, 1, 2].map((k) => {
      const n = i + k + 1
      const base = CORPUS_LINES[n % CORPUS_LINES.length] as string
      return base.replace('。', `（境界${n}）。`)
    })
    chunks.push(`<p>\u3000${lines.join('')}</p>`)
  }
  return makeEpub({ title: '境界の書', author: '検証著者', nav: [['境界の一章', 'p1.xhtml']], pages: [chunks.join('')] })
}

/** 极端排版边界样本：纯图章、超长单段、密集注音、跨栏长句 */
export function edgeReaderBook(): Uint8Array {
  const denseRuby = Array.from(
    { length: 45 },
    (_, i) => `<ruby>雨雲<rt>あまぐも</rt></ruby>が<ruby>薄明<rt>はくめい</rt></ruby>の<ruby>空<rt>そら</rt></ruby>を<ruby>覆<rt>おお</rt></ruby>い、<ruby>遠雷<rt>えんらい</rt></ruby>が<ruby>静寂<rt>せいじゃく</rt></ruby>を<ruby>揺<rt>ゆ</rt></ruby>らす（密注${i + 1}）。`,
  ).join('')
  const crossColumn = '夜の長い回廊を歩きながら、窓の外に広がる湿った庭と揺れる灯りを見つめ続け、遠くの丘から運ばれてくる草の匂いと古い柱時計の響きを同時に胸の奥へ刻み込み、明日もまた同じ場所で同じ物語の続きを開いて言葉の連なりを確かめようと静かに心に決めたのであった。'
  return makeEpub({
    title: '境界組版',
    author: '検証著者',
    images: { 'plate.svg': drawing(800, 1200, '#5a6b8c') },
    nav: [
      ['一　密注と長段', 'p1.xhtml'],
      ['二　挿絵の章', 'p2.xhtml'],
      ['三　結び', 'p3.xhtml'],
    ],
    pages: [`<h2>一　密注と長段</h2><p>\u3000${denseRuby}</p><p>\u3000${crossColumn}</p><p>\u3000最後の短い確認文である。</p>`, '<div><img src="plate.svg" alt="全頁挿絵"/></div>', `<h2>三　結び</h2>${filler(12)}`],
  })
}

/** 交给选文件的输入框 */
export const file = (bytes: Uint8Array = rain(), name = 'rain.epub') => ({ name, mimeType: 'application/epub+zip', buffer: Buffer.from(bytes) })

export const inlineBook = () => makeEpub({ title: '雨の本', author: '某人', nav: [['雪の朝', 'p1.xhtml']], images: { 'letter.svg': drawing(48, 48, '#a64') }, pages: [`<h2>雪の朝</h2><p>この本はＹ<img src="letter.svg"/>ＩＢＡです。</p>${filler(40)}`] })
