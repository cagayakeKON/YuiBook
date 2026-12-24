import { type Messages, matchUiLanguage, pseudo, resources, type UiLanguage } from '@yuibook/locales'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: Messages
  }
}

const PSEUDO = 'en-XA'
export const pickLanguage = (setting: string | null): UiLanguage => (setting && setting in resources ? (setting as UiLanguage) : matchUiLanguage(navigator.languages))

/** 测试时在地址后面加 ?pseudo，界面换成假语言 */
const usePseudo = new URLSearchParams(location.search).has('pseudo')
export async function startI18n(setting: string | null): Promise<void> {
  const lng = usePseudo ? PSEUDO : pickLanguage(setting)
  document.documentElement.lang = lng
  await i18next.use(initReactI18next).init({
    lng,
    fallbackLng: 'zh-Hans',
    defaultNS: 'common',
    ns: Object.keys(resources['zh-Hans']),
    resources: { ...resources, ...(usePseudo ? { [PSEUDO]: pseudo(resources.en) } : {}) },
    interpolation: { escapeValue: false },
    // 中文的几个变形之间不用隔开，写的就是空的
    returnEmptyString: true,
  })
  // 数字怎么写由语言决定。percent 收 0 到 100，money 是两位小数，about 是粗算的，只留两位有效数字。货币的名字写在句子里
  i18next.services.formatter?.add('percent', (v, lang) => new Intl.NumberFormat(lang, { style: 'percent' }).format(v / 100))
  i18next.services.formatter?.add('money', (v, lang) => new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v))
  // 花了多少钱。很小的多写一位，不写成 0.00
  i18next.services.formatter?.add('fine', (v, lang) => {
    const digits = v === 0 || v >= 0.095 ? 2 : 3
    return new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v > 0 ? Math.max(v, 0.001) : v)
  })
  // 占多少 MB，收字节数。不多的写一位小数，不写成 0
  i18next.services.formatter?.add('megabytes', (v, lang) => new Intl.NumberFormat(lang, { maximumFractionDigits: v < 9.5e6 ? 1 : 0 }).format(Math.max(0.1, v / 1e6)))
  // 一串名字。汉字和拉丁字母挨着时空一格
  i18next.services.formatter?.add('names', (v, lang) =>
    new Intl.ListFormat(lang)
      .format(v)
      .replace(/([\w.])(\p{Script=Han})/gu, '$1 $2')
      .replace(/(\p{Script=Han})([\w.])/gu, '$1 $2'),
  )
  i18next.services.formatter?.add('about', (v, lang) => new Intl.NumberFormat(lang, { maximumSignificantDigits: 2 }).format(v))
}
export async function changeLanguage(setting: string | null): Promise<void> {
  if (usePseudo) return
  const lng = pickLanguage(setting)
  await i18next.changeLanguage(lng)
  document.documentElement.lang = lng
}
export { i18next }
