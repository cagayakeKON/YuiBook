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
/** 只有一章，很长，每段长短不一样，中间夹着一张图。用来看打开时画多少、动不动 */
export const longBook = (): Uint8Array => {
  const paragraph = (n: number) => `<p>\u3000${`<ruby>雨<rt>あめ</rt></ruby>が降っていた。私は窓のそばで本を${n}冊読んでいた。`.repeat((n % 4) + 1)}</p>`
  const some = (from: number, count: number) => Array.from({ length: count }, (_, i) => paragraph(from + i)).join('')
  return makeEpub({ title: '長い雨', author: '某人', nav: [['一　長い雨', 'p1.xhtml']], images: { 'art.svg': drawing(800, 1200, '#a64') }, pages: [`<h2>一　長い雨</h2>${some(1, 45)}<div><img src="art.svg" alt="雨の絵"/></div>${some(46, 45)}`] })
}
/** 交给选文件的输入框 */
export const file = (bytes: Uint8Array = rain(), name = 'rain.epub') => ({ name, mimeType: 'application/epub+zip', buffer: Buffer.from(bytes) })
