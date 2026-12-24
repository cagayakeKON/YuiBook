import enAccount from './en/account.json' with { type: 'json' }
import enApps from './en/apps.json' with { type: 'json' }
import enCommon from './en/common.json' with { type: 'json' }
import enExplain from './en/explain.json' with { type: 'json' }
import enFavorites from './en/favorites.json' with { type: 'json' }
import enImport from './en/import.json' with { type: 'json' }
import enJobs from './en/jobs.json' with { type: 'json' }
import enLookup from './en/lookup.json' with { type: 'json' }
import enPlayer from './en/player.json' with { type: 'json' }
import enPos from './en/pos.json' with { type: 'json' }
import enPrepare from './en/prepare.json' with { type: 'json' }
import enReader from './en/reader.json' with { type: 'json' }
import enSettings from './en/settings.json' with { type: 'json' }
import enShelf from './en/shelf.json' with { type: 'json' }
import enSound from './en/sound.json' with { type: 'json' }
import zhAccount from './zh-Hans/account.json' with { type: 'json' }
import zhApps from './zh-Hans/apps.json' with { type: 'json' }
import zhCommon from './zh-Hans/common.json' with { type: 'json' }
import zhExplain from './zh-Hans/explain.json' with { type: 'json' }
import zhFavorites from './zh-Hans/favorites.json' with { type: 'json' }
import zhImport from './zh-Hans/import.json' with { type: 'json' }
import zhJobs from './zh-Hans/jobs.json' with { type: 'json' }
import zhLookup from './zh-Hans/lookup.json' with { type: 'json' }
import zhPlayer from './zh-Hans/player.json' with { type: 'json' }
import zhPos from './zh-Hans/pos.json' with { type: 'json' }
import zhPrepare from './zh-Hans/prepare.json' with { type: 'json' }
import zhReader from './zh-Hans/reader.json' with { type: 'json' }
import zhSettings from './zh-Hans/settings.json' with { type: 'json' }
import zhShelf from './zh-Hans/shelf.json' with { type: 'json' }
import zhSound from './zh-Hans/sound.json' with { type: 'json' }

/** zh-Hans 是底稿，其他语言照它翻译 */
export const resources = {
  'zh-Hans': { account: zhAccount, apps: zhApps, common: zhCommon, explain: zhExplain, favorites: zhFavorites, import: zhImport, jobs: zhJobs, lookup: zhLookup, player: zhPlayer, pos: zhPos, prepare: zhPrepare, reader: zhReader, settings: zhSettings, shelf: zhShelf, sound: zhSound },
  en: { account: enAccount, apps: enApps, common: enCommon, explain: enExplain, favorites: enFavorites, import: enImport, jobs: enJobs, lookup: enLookup, player: enPlayer, pos: enPos, prepare: enPrepare, reader: enReader, settings: enSettings, shelf: enShelf, sound: enSound },
}
export type UiLanguage = keyof typeof resources
export type Messages = (typeof resources)['zh-Hans']
/** 每种语言用它自己的名字 */
export const uiLanguages: { code: UiLanguage; name: string }[] = [
  { code: 'zh-Hans', name: '简体中文' },
  { code: 'en', name: 'English' },
]

/** 从系统的语言里挑一种会的，都不会就用英语 */
export function matchUiLanguage(wanted: readonly string[]): UiLanguage {
  for (const w of wanted) {
    const base = w.toLowerCase().split('-')[0]
    if (base === 'zh') return 'zh-Hans'
    const found = uiLanguages.find((l) => l.code === base)
    if (found) return found.code
  }
  return 'en'
}

/** 测试用的假语言：每条文字变长、带括号，写死的字和放不下的地方一眼看得出来 */
export function pseudo<T>(messages: T): T {
  if (typeof messages === 'string') {
    const text = messages.replace(/\{\{[^}]*\}\}|[a-z]/gi, (m) => (m.length > 1 ? m : (ACCENTS[m] ?? m)))
    return `[${text}${' ~~~~'.repeat(Math.ceil((messages.length * 0.4) / 5))}]` as T
  }
  if (messages && typeof messages === 'object') return Object.fromEntries(Object.entries(messages).map(([k, v]) => [k, pseudo(v)])) as T
  return messages
}
const ACCENTS: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', n: 'ñ', c: 'ç' }
