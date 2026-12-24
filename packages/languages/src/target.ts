/** 只拦截明显写错语言的回答。引文、短人名、数字、日语中的汉字词都可能和原文一样。 */
export function wrongTarget(value: string, native: string): boolean {
  const text = value.replace(/[「『“"][^」』”"]*[」』”"]/gu, '')
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0
  const kana = text.match(/[ぁ-ゖァ-ヺ]/gu)?.length ?? 0
  if (native === 'en') return !latin && (han + kana >= 4 || kana >= 2)
  if (native === 'ja' && !kana && /[这们说译书语让为动过问时见话词释]/u.test(text)) return true
  if (native === 'zh-Hans' && kana >= 4 && kana > han) return true
  return !han && !kana && (text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/gu)?.length ?? 0) >= 5
}
