/** 解释用的语言，也就是用户的母语 */
export interface Native {
  code: string
  /** 英语里叫什么，写在提示词里 */
  name: string
  /** 写解释时的要求，英语写 */
  notes: string
}
/** 旧库和没有语言标记的记录使用简体中文 */
export const NATIVE = 'zh-Hans'

export const nativeLanguages = [
  { code: NATIVE, label: '简体中文', name: 'Simplified Chinese', notes: 'Use mainland Chinese wording and Chinese punctuation, with 「」 for quoted words.' },
  { code: 'en', label: 'English', name: 'English', notes: 'Use plain, idiomatic English. Explain unfamiliar terms in everyday words.' },
  { code: 'ja', label: '日本語', name: 'Japanese', notes: 'Use natural, accessible Japanese, Japanese punctuation and 「」 for quoted words. Avoid difficult kanji and jargon.' },
] as const satisfies readonly (Native & { label: string })[]
export type NativeCode = (typeof nativeLanguages)[number]['code']
/** 默认解释语言的内置阅读示例。原文与释义独立于界面语言。 */
export const readingPreview = {
  original: '雨がやんだ。',
  meanings: { 'zh-Hans': '雨停了。', en: 'The rain stopped.', ja: '雨が降らなくなった。' } satisfies Record<NativeCode, string>,
}
/** 桌面设置预览《梦十夜》的第一句，注音跟着原字走。 */
export const dreamPreview = {
  credit: '夢十夜 · 夏目漱石',
  words: [['こんな'], ['夢', 'ゆめ'], ['を'], ['見', 'み'], ['た。']] as const,
  meanings: { 'zh-Hans': '我做了这样一个梦。', en: 'I had this dream.', ja: 'こんな夢を見ました。' } satisfies Record<NativeCode, string>,
}
export const isNativeLang = (value: unknown): value is NativeCode => nativeLanguages.some((entry) => entry.code === value)

/** 仅在初始化新资料库时按设备语言的偏好顺序选一次。 */
export function matchNativeLanguage(wanted: readonly string[]): NativeCode {
  for (const tag of wanted) {
    const lang = tag.split(/[-_]/, 1)[0]?.toLowerCase()
    if (lang === 'zh') return NATIVE
    if (isNativeLang(lang)) return lang
  }
  return 'en'
}

/** 没有专门写要求的母语也能用，只是少了那几句要求 */
export const native = (code: string): Native => nativeLanguages.find((n) => n.code === code) ?? { code, name: new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code, notes: '' }
