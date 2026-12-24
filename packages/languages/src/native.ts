/** 解释用的语言，也就是用户的母语 */
export interface Native {
  code: string
  /** 英语里叫什么，写在提示词里 */
  name: string
  /** 写解释时的要求，英语写 */
  notes: string
}
/** 现在只有中文母语。以后能选时，从设置里来 */
export const NATIVE = 'zh-Hans'

const known: readonly Native[] = [{ code: 'zh-Hans', name: 'Simplified Chinese', notes: 'Use mainland Chinese wording and Chinese punctuation, with 「」 for quoted words.' }]

/** 没有专门写要求的母语也能用，只是少了那几句要求 */
export const native = (code: string): Native => known.find((n) => n.code === code) ?? { code, name: new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code, notes: '' }
