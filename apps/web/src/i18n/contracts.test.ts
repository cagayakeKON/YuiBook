import { resources } from '@yuibook/locales'
import { favoriteKinds, posCodes } from '@yuibook/shared'
import { expect, test } from 'vitest'
import { MODELS, USES } from '../engine/models.ts'

/** 模板前后缀只能查出一整组都漏掉的情况。枚举增加时还要逐个确认运行时会拼出的键。 */
for (const [language, { common, pos, settings }] of Object.entries(resources)) {
  test(`${language} 所有收藏分类、词性都有显示名称`, () => {
    for (const kind of ['all', ...favoriteKinds] as const) expect(common.kind[kind]).toMatch(/\S/)
    for (const code of posCodes) expect(pos.tag[code]).toMatch(/\S/)
  })
  test(`${language} 每种模型用途、提供方和推荐说明都有对应翻译`, () => {
    for (const use of USES) {
      const { suggested, service } = MODELS[use]
      for (const key of ['about', 'name', 'does'] as const) expect(settings.models[use][key]).toMatch(/\S/)
      for (const key of ['use', 'hint', 'placeholder'] as const) expect(settings.keys[service][key]).toMatch(/\S/)
      for (const { note } of suggested) if (note) expect(settings.models.note[note]).toMatch(/\S/)
    }
  })
}
