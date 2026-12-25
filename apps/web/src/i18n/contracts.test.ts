import { languages } from '@yuibook/languages'
import { resources, terms } from '@yuibook/locales'
import { favoriteKinds, posCodes } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { MODELS, USES } from '../engine/models.ts'
import { THEME_COLOR_SWATCHES } from '../theme/presets.ts'

/** 模板前后缀只能查出一整组都漏掉的情况。枚举增加时还要逐个确认运行时会拼出的键。 */
for (const [language, { common, settings }] of Object.entries(resources)) {
  test(`${language} 所有收藏分类都有显示名称`, () => {
    for (const kind of ['all', ...favoriteKinds] as const) expect(common.kind[kind]).toMatch(/\S/)
  })
  test(`${language} 每种模型用途、提供方和推荐说明都有对应翻译`, () => {
    for (const use of USES) {
      const { suggested, service } = MODELS[use]
      for (const key of ['about', 'name', 'does'] as const) expect(settings.models[use][key]).toMatch(/\S/)
      for (const key of ['use', 'hint', 'placeholder'] as const) expect(settings.keys[service][key]).toMatch(/\S/)
      for (const { note } of suggested) if (note) expect(settings.models.note[note]).toMatch(/\S/)
    }
  })
  test(`${language} 每组内置主题色都有显示名称`, () => {
    for (const swatch of THEME_COLOR_SWATCHES) expect(settings.themeColor.swatches[swatch.id]).toMatch(/\S/)
  })
}
for (const [native, { word, use }] of Object.entries(terms)) {
  test(`解释语言是 ${native} 时，所有词性都有叫法`, () => {
    for (const code of posCodes) expect(word[code]).toMatch(/\S/)
  })
  test(`解释语言是 ${native} 时，自动词他动词、可数不可数都有叫法`, () => {
    for (const { explain } of languages) for (const code of explain.uses.codes) expect((use as Record<string, string>)[code]).toMatch(/\S/)
  })
}
