import { drawing, filler, makeEpub } from '@yuibook/importer/testing'

/** 现做的一本小书：彩页、三章、注音、整页的插图 */
export const rain = (): Uint8Array =>
  makeEpub({
    title: '雨の本',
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
/** 交给选文件的输入框 */
export const file = (bytes: Uint8Array = rain(), name = 'rain.epub') => ({ name, mimeType: 'application/epub+zip', buffer: Buffer.from(bytes) })
