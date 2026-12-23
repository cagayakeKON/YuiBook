import type { PosCode } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'

interface Tagged {
  pos: PosCode
  type?: string | undefined
  form?: string[] | undefined
}
/** 词性代码 → 界面语言里的叫法，比如“动词·过去” */
export function usePosLabel(): (word: Tagged, lang: string) => string {
  const { t, i18n } = useTranslation('pos')
  return ({ pos, type, form }, lang) => {
    // 同一个代码在不同语言里叫法不同，先找这种语言专用的
    const name = (group: 'tag' | 'form', code: string): string => {
      const special = `${group}.${lang}_${code}`
      const common = `${group}.${code}`
      const key = i18n.exists(special, { ns: 'pos' }) ? special : i18n.exists(common, { ns: 'pos' }) ? common : null
      return key ? t(key as 'tag.NOUN') : code
    }
    const tag = name('tag', type ? `${pos}_${type}` : pos)
    if (!form?.length) return tag
    return t('withForm', { tag, form: form.map((f) => name('form', f)).join(t('formSeparator')) })
  }
}
