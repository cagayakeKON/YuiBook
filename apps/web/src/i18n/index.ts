import { type Messages, matchUiLanguage, pseudo, resources, type UiLanguage } from '@yuibook/locales'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'

import { background } from '../errors.ts'
import { setNotificationLanguage } from '../platform/index.ts'

const syncLanguage = (language: string) => background(() => setNotificationLanguage(language), { area: 'app', level: 'warning', code: 'app.locale', recovering: true })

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
  void syncLanguage(lng)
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
  // 空间，收字节数。小的写 MB，大的写 GB
  i18next.services.formatter?.add('size', (v, lang) => {
    const [n, unit] = v < 1e9 ? [v / 1e6, 'MB'] : [v / 1024 ** 3, 'GB']
    return `${new Intl.NumberFormat(lang, { maximumFractionDigits: n < 9.5 ? 1 : 0 }).format(n && Math.max(0.1, n))} ${unit}`
  })
  // 一串名字。汉字和拉丁字母挨着时空一格
  i18next.services.formatter?.add('names', (v, lang) =>
    new Intl.ListFormat(lang)
      .format(v)
      .replace(/([\w.])(\p{Script=Han})/gu, '$1 $2')
      .replace(/(\p{Script=Han})([\w.])/gu, '$1 $2'),
  )
  // 哪几页，收页码。连着的写成一段，太多时只写前面几处
  i18next.services.formatter?.add('pages', (v: number[], lang) => {
    const groups: [number, number][] = []
    for (const n of v) {
      const last = groups.at(-1)
      if (last?.[1] === n - 1) last[1] = n
      else groups.push([n, n])
    }
    const list = groups.slice(0, 5).map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`))
    return groups.length > 5 ? `${list.join(lang?.startsWith('zh') ? '、' : ', ')}…` : new Intl.ListFormat(lang, { type: 'conjunction' }).format(list).replace(/(\d)(\p{Script=Han})(\d)/gu, '$1 $2 $3')
  })
  // 后面接着汉字的名字，拉丁字母或右括号结尾的空一格
  i18next.services.formatter?.add('before', (v, lang) => (lang?.startsWith('zh') ? String(v).replace(/[\w.)]$/, '$& ') : v))
  // 夹在汉字中间的名字，拉丁字母或括号开头/结尾的在对应侧空一格
  i18next.services.formatter?.add('around', (v, lang) =>
    lang?.startsWith('zh')
      ? String(v)
          .replace(/^[\w.(]/, ' $&')
          .replace(/[\w.)]$/, '$& ')
      : v,
  )
  // 多久以前，收时间。超过一个月的写日期
  i18next.services.formatter?.add('ago', (v, lang) => {
    const minutes = Math.max(0, (Date.now() - v) / 60_000)
    const [n, unit] = minutes < 60 ? ([minutes, 'minute'] as const) : minutes < 1440 ? ([minutes / 60, 'hour'] as const) : ([minutes / 1440, 'day'] as const)
    if (n > 30 && unit === 'day') return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(v)
    return new Intl.RelativeTimeFormat(lang).format(-Math.floor(n), unit).replace(/(\d)(\p{Script=Han})/gu, '$1 $2')
  })
  // 哪一刻，收时间。今天、昨天的写“今天 14:20”，再早的写日期
  i18next.services.formatter?.add('moment', (v, lang) => {
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(v).setHours(0, 0, 0, 0)) / 86_400_000)
    const day = days < 2 ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-Math.max(0, days), 'day') : new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }).format(v)
    return `${day} ${new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(v)}`
  })
  i18next.services.formatter?.add('about', (v, lang) => new Intl.NumberFormat(lang, { maximumSignificantDigits: 2 }).format(v))
}
export async function changeLanguage(setting: string | null): Promise<void> {
  if (usePseudo) return
  const lng = pickLanguage(setting)
  await i18next.changeLanguage(lng)
  document.documentElement.lang = lng
  void syncLanguage(lng)
}
export { i18next }
