import { type FakePdf, justify, makePdf, typeset } from '@yuibook/importer/testing/pdf'

const RAIN = '雨は朝から降り続いていた。駅までの道は思ったより長く、靴の底に水がしみてきた。'
const SHOP = '店の主人は黙ってうなずき、奥の戸を開けた。灯りの消えた町は、まるで別の場所のように見えた。'
const story = (from: number, count: number) => Array.from({ length: count }, (_, i) => `\u3000${from + i}番目の駅で、${i % 3 ? RAIN : SHOP}${i % 2 ? SHOP : ''}`)

/** 现做的日语小说：封面图、两章、书眉和页码。竖排时字体不内嵌，要用编码表 */
export const novel = ({ vertical = true, ...more }: Partial<FakePdf> & { vertical?: boolean } = {}): Uint8Array<ArrayBuffer> =>
  makePdf({
    title: '雨の駅',
    author: '某人',
    ...more,
    pages: [{ texts: [], picture: [0, 0, 420, 595] }, ...typeset({ paragraphs: [{ heading: '第一章　朝' }, '\u3000平塚先生が雪を見た。', ...story(1, 12), { heading: '第二章　夜' }, ...story(20, 12), '\u3000猫が一匹いた。'], vertical, header: '雨の駅', footer: '{n}' }), ...(more.pages ?? [])],
  })
/** 英语：两端对齐，行末断开的词要接回来，段落跨页 */
export const english = (): Uint8Array<ArrayBuffer> => {
  const lines = ['It was raining when the train left the small station, and nobody in', 'the carriage seemed to notice. The old man by the window had an extraor-', 'dinary hat, which he held on his knees as though it were a sleeping cat.']
  const texts = (n: number) => [{ text: `${n}`, x: 200, y: 560, size: 8, font: 'latin' as const }, ...Array.from({ length: 8 }, (_, i) => justify(lines, { y: 60 + i * 56, width: 320, indent: 14 })).flat()]
  return makePdf({ title: 'The Station', author: 'Nobody', pages: [{ texts: texts(1) }, { texts: texts(2) }, { texts: texts(3) }] })
}
/** 每一种要提醒的都有：三页没有字、一页乱码、一页打不开 */
export const troubled = (): Uint8Array<ArrayBuffer> => {
  const blank = { texts: [], picture: [0, 0, 420, 595] as [number, number, number, number] }
  const bare = { texts: Array.from({ length: 10 }, (_, i) => ({ text: '雨は朝から降り続いていた駅までの道', x: 60, y: 70 + i * 18, size: 10, font: 'bare' as const })) }
  return novel({ pages: [blank, blank, blank, bare, { texts: [], broken: true }] })
}
/** 只有图，没有字 */
export const scan = (): Uint8Array<ArrayBuffer> => makePdf({ pages: Array.from({ length: 4 }, () => ({ texts: [], picture: [0, 0, 420, 595] })) })

export const pdfFile = (bytes: Uint8Array, name = 'rain.pdf') => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
