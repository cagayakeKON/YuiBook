export const KANJI = /[\u3400-\u9fff\uf900-\ufaff々〆\u{20000}-\u{3ffff}]/u
export const hasKanji = (s: string): boolean => KANJI.test(s)
export const isKana = (s: string): boolean => /^[\u3041-\u309f\u30a1-\u30ff・]+$/.test(s)
export const isKatakana = (s: string): boolean => /^[\u30a1-\u30ff・]+$/.test(s)

export const toHiragana = (s: string): string => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
export const toKatakana = (s: string): string => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))

export const SMALL = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/
/** 小假名都换成大的，用来比较：しょ → しよ */
export const enlarge = (s: string): string => s.replace(/[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
/** 只差平片假名、小假名大小的，算同一个读音 */
export const sameReading = (a: string, b: string): boolean => enlarge(toHiragana(a)) === enlarge(toHiragana(b))

/** 外来词里几乎不会是两个大假名的组合 */
const loanword = (s: string): string =>
  s
    .replace(/([キシチニヒミリギジヂビピ])([ヤユヨ])/g, (_, a: string, b: string) => a + String.fromCharCode(b.charCodeAt(0) - 1))
    .replace(/([フヴ])([アイエオ])/g, (_, a: string, b: string) => a + String.fromCharCode(b.charCodeAt(0) - 1))
    .replace(/([シジチ])エ/g, '$1ェ')
    .replace(/([テデ])イ(?=ー)/g, '$1ィ')
    .replace(/(?<=[ァ-ヺー])ツ(?=[カ-トハ-ポ])/g, 'ッ')

/** 单个汉字的音读：しよう、しゆく、きよ。这几个字的训读本来就是大假名 */
const NATIVE: Record<string, string> = { きよ: '清浄潔聖', みや: '宮雅', ひや: '冷', みゆ: '' }
const ON = /^([きしちにひみりぎじぢびぴ])([やゆよ])([うくつんき]?)$/

/**
 * 有的书把注音里的小假名全部印成大的，按词典和发音规则改回来。
 * 都不能确定的保持原样，因为 みやこ 本来就是大的。
 */
export function restore(raw: string, dictionary: string | undefined, base: string): string {
  if (dictionary && sameReading(raw, dictionary)) return isKatakana(raw) ? toKatakana(dictionary) : toHiragana(dictionary)
  if (isKatakana(raw)) return loanword(raw)
  const on = ON.exec(raw)
  if (on && [...base].length === 1 && !NATIVE[raw]?.includes(base)) return `${on[1]}${String.fromCharCode((on[2] ?? '').charCodeAt(0) - 1)}${on[3]}`
  return raw
}
