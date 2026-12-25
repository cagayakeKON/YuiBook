import { ids } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Favorites extends Base {
  readonly root = this.get(ids.favorites.page)
  readonly density = this.get(ids.favorites.density)
  /** 紧凑列表里的行 */
  readonly compact = this.page.locator('li[data-compact]')
  details = (text: string) => this.get(ids.favorites.details, text)
  readonly items = this.get(ids.favorites.item)
  item = (text: string) => this.get(ids.favorites.item, text)
  /** 整行，朗读按钮也在里面 */
  row = (text: string) => this.page.locator('li').filter({ has: this.item(text) })
  speak = (text: string) => this.get(ids.favorites.itemSpeak, text)
  readonly add = this.get(ids.favorites.add)
  readonly playAll = this.get(ids.favorites.playAll)
  readonly scope = this.get(ids.favorites.scope)
  readonly mine = this.get(ids.favorites.mine)
  readonly reset = this.get(ids.favorites.reset)
  readonly search = this.get(ids.favorites.search)
  /** 宽屏上右边的解释 */
  readonly detail = this.get(ids.favorites.detail)
  readonly none = this.get(ids.favorites.none)
  /** 没有找到时，拿这几个字去查 */
  readonly lookUp = this.get(ids.favorites.lookUp)
  readonly empty = this.get(ids.favorites.empty)
  readonly clearSamples = this.get(ids.favorites.clearSamples)
  kind = (v: 'all' | 'word' | 'sentence' | 'grammar') => this.get(ids.favorites.kind, v)
  /** 右键或长按一条时的菜单 */
  menuItem = (item: 'Copy' | 'Edit' | 'Remove') => this.get(ids.favorites[`menu${item}`])
  async menu(item: 'Select' | 'CopyAll' | 'Tags') {
    await this.get(ids.favorites.more).click()
    await this.get(ids.favorites[`menu${item}`]).click()
  }
  readonly edit = {
    dialog: this.get(ids.favorites.editDialog),
    text: this.get(ids.favorites.editText),
    reading: this.get(ids.favorites.editReading),
    meaning: this.get(ids.favorites.editMeaning),
    extras: this.get(ids.favorites.extras),
    note: this.get(ids.favorites.editNote),
    hint: this.get(ids.favorites.editHint),
    save: this.get(ids.favorites.editSave),
    cancel: this.get(ids.favorites.editCancel),
  }
  readonly pick = {
    bar: this.get(ids.favorites.pickBar),
    all: this.get(ids.favorites.pickAll),
    count: this.get(ids.favorites.pickCount),
    tag: this.get(ids.favorites.pickTag),
    remove: this.get(ids.favorites.pickRemove),
    exit: this.get(ids.favorites.pickExit),
  }
  readonly tag = {
    dialog: this.get(ids.favorites.tagDialog),
    // 宽屏上右边的解释里也有标签，这里要的是窗口里的
    option: (name: string) =>
      this.get(ids.favorites.tagDialog)
        .getByTestId(ids.favorites.tag)
        .and(this.page.locator(`[data-id="${name}"]`)),
    input: this.get(ids.favorites.tagDialog).getByTestId(ids.favorites.tagNew),
    save: this.get(ids.favorites.tagSave),
  }
  readonly tags = {
    dialog: this.get(ids.favorites.tagsDialog),
    names: this.get(ids.favorites.tagsName),
    remove: (name: string) => this.get(ids.favorites.tagsDelete, name),
    save: this.get(ids.favorites.tagsSave),
  }
}
