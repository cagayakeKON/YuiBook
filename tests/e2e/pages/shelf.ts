import type { Locator } from '@playwright/test'
import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Shelf extends Base {
  readonly root = this.get(ids.shelf.page)
  /** 摊开的那一本 */
  readonly openBook = this.get(ids.shelf.openBook)
  readonly playPreview = this.get(ids.shelf.play)
  readonly read = this.get(ids.shelf.read)
  readonly art = this.get(ids.shelf.art)
  readonly passage = this.get(ids.shelf.text)
  readonly translate = this.get(ids.shelf.translate)
  readonly translation = this.get(ids.shelf.translation)
  readonly excerpt = this.get(ids.shelf.excerpt)
  readonly excerptHandle = this.get(ids.shelf.excerptHandle)
  readonly excerptText = this.get(ids.shelf.excerptText)
  readonly excerptClose = this.get(ids.shelf.excerptClose)
  readonly excerptRead = this.get(ids.shelf.excerptRead)
  readonly more = this.get(ids.shelf.more)
  readonly expand = this.get(ids.shelf.expand)
  readonly collapse = this.get(ids.shelf.collapse)
  readonly view = this.get(ids.shelf.view)
  readonly preview = this.get(ids.shelf.preview)
  readonly quote = this.get(ids.shelf.quote)
  readonly next = this.get(ids.shelf.quoteNext)
  readonly quoteText = this.get(ids.shelf.quoteText)
  bookTitle = (id: string) => this.get(ids.shelf.bookTitle, id)
  async select(kind: 'filter' | 'status' | 'sort', value: string) {
    await this.get(ids.shelf[kind]).click()
    await this.get(partOf.option(ids.shelf[kind]), value).click()
  }
  /** 手机 Chromium 下从封面或抓手中间拖动，包含浏览器对触摸滚动与点击的判定。 */
  async swipe(direction: 'left' | 'right' | 'up') {
    const start = direction === 'up' ? this.expand : this.art
    await this.drag(start, direction === 'left' ? -120 : direction === 'right' ? 120 : 0, direction === 'up' ? -120 : 0)
  }
  async drag(start: Locator, dx: number, dy: number, beforeRelease?: () => Promise<void>) {
    // 弹层收起和撤销提示期间，手指应等到按钮真正能接收事件。
    await start.tap({ trial: true })
    const box = await start.boundingBox()
    if (!box) throw new Error('书架按钮不可见')
    const cdp = await this.page.context().newCDPSession(this.page)
    try {
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] })
      }
      await beforeRelease?.()
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await cdp.detach()
    }
  }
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
  /** 手机的书本菜单，从屏幕下沿升起 */
  readonly bookSheet = this.get(ids.shelf.bookSheet)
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
    volume: this.get(ids.shelf.editVolume),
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
