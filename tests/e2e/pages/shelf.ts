import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Shelf extends Base {
  readonly root = this.get(ids.shelf.page)
  /** 摊开的那一本 */
  readonly openBook = this.get(ids.shelf.openBook)
  readonly playPreview = this.get(ids.shelf.play)
  readonly read = this.get(ids.shelf.read)
  readonly empty = this.get(ids.shelf.empty)
  /** 空书架上点了就导入的那一块 */
  readonly dropZone = this.get(ids.shelf.drop)
  readonly restore = this.get(ids.shelf.restore)
  readonly phoneSearch = this.get(ids.shelf.phoneSearch)
  readonly toggleSearch = this.get(ids.shelf.searchToggle)
  readonly paste = this.get(ids.shelf.emptyImport)
  readonly moreResults = this.get(ids.shelf.foundAll)
  readonly samples = this.get(ids.shelf.samples)
  readonly foundItems = this.get(ids.shelf.foundItem)
  readonly lookUp = this.get(ids.shelf.lookUp)
  readonly search = this.get(ids.shelf.search)
  readonly importing = this.get(ids.shelf.importing)
  readonly books = this.get(ids.shelf.book)
  spine = (id: string) => this.get(ids.shelf.spine, id)
  book = (id: string) => this.get(ids.shelf.book, id)
  /** 还在云端、正在下载的书，封面角上的按钮和书名下面的一句。data-state 是现在的样子 */
  cloudBadge = (id: string) => this.get(ids.shelf.cloudBadge, id)
  readonly cloudBadges = this.get(ids.shelf.cloudBadge)
  cloudText = (id: string) => this.get(ids.shelf.book, id).getByTestId(ids.shelf.cloudText)
  cover = (id: string) => this.get(ids.shelf.bookCover, id)
  openMenu = (id: string) => this.get(ids.shelf.bookMenu, id).click()
  async menu(id: string, item: 'Open' | 'Edit' | 'Cover' | 'Audio' | 'Favorites' | 'Restart' | 'Finish' | 'Prepare' | 'Download' | 'Remove') {
    await this.openMenu(id)
    await this.menuItem(item).click()
  }
  menuItem = (item: 'Open' | 'Edit' | 'Cover' | 'Audio' | 'Favorites' | 'Restart' | 'Finish' | 'Prepare' | 'Download' | 'Remove') => this.get(ids.shelf[`menu${item}`])
  async find(query: string) {
    // 从书中返回时，先等书架进入可操作状态，再按当前布局选择入口。
    await this.search.or(this.phoneSearch).or(this.toggleSearch).first().waitFor()
    if (!(await this.search.isVisible())) await ((await this.phoneSearch.isVisible()) ? this.phoneSearch : this.toggleSearch).click()
    await this.search.fill(query)
  }
  readonly edit = {
    dialog: this.get(ids.shelf.editDialog),
    title: this.get(ids.shelf.editTitle),
    explanation: this.get(ids.shelf.editExplainLanguage),
    explanationOption: (code: string) => this.get(partOf.option(ids.shelf.editExplainLanguage), code),
    hint: this.get(ids.shelf.editExplainHint),
    cancel: this.get(ids.shelf.editCancel),
    text: this.get(ids.shelf.editText),
    reset: this.get(ids.shelf.editReset),
    save: this.get(ids.shelf.editSave),
  }
  readonly covers = { dialog: this.get(ids.shelf.coverDialog), option: (kind: 'art' | 'title' | 'image') => this.get(ids.shelf.coverOption, kind), file: this.file(ids.shelf.coverFile) }
}
