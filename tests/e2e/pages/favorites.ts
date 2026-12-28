import { expect } from '@playwright/test'
import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Favorites extends Base {
  readonly root = this.get(ids.favorites.page)
  /** 手机用整页，宽屏用浮层，栏数、排序（手机）和词条内容在一起。 */
  readonly display = this.get(ids.favorites.display)
  readonly displayPage = this.get(ids.favorites.displayPage)
  readonly doneDisplay = this.get(ids.favorites.displayDone)
  readonly showReading = this.get(ids.favorites.showReading)
  readonly showTags = this.get(ids.favorites.showTags)
  readonly showMeaning = this.get(ids.favorites.showMeaning)
  readonly conceal = this.get(ids.favorites.conceal)
  reviewFlag = (text: string) => this.get(ids.favorites.reviewFlag, text)
  readonly focusReview = this.get(ids.favorites.focusReview)
  readonly reviewKnown = this.get(ids.favorites.reviewKnown)
  readonly reviewCurrent = this.get(ids.favorites.reviewCurrent)
  reveal = (text: string) => this.get(ids.favorites.reveal, text)
  readonly showQuote = this.get(ids.favorites.showQuote)
  readonly compact = this.get(ids.favorites.density, 'compact')
  readonly columnButtons = this.get(ids.favorites.columns)
  column = (n: number) => this.get(ids.favorites.columns, String(n))
  async columns(n: number) {
    await this.display.click()
    await this.column(n).click()
    if (await this.doneDisplay.isVisible()) await this.doneDisplay.click()
    else await this.page.keyboard.press('Escape')
    await expect(this.displayPage).toBeHidden()
  }
  readonly sort = this.get(ids.favorites.sort)
  order = (v: 'recent' | 'oldest' | 'book') => this.get(ids.favorites.order, v)
  phoneOrder = (v: 'recent' | 'oldest' | 'book') => this.get(ids.favorites.sort, v)
  async sortBy(v: 'recent' | 'oldest' | 'book') {
    if (await this.sort.isVisible()) {
      await this.sort.click()
      await this.order(v).click()
      await expect(this.order(v)).toBeHidden()
    } else {
      await this.display.click()
      await this.phoneOrder(v).click()
      await this.doneDisplay.click()
      await expect(this.displayPage).toBeHidden()
    }
  }
  /** 第一行真的排了几栏，每一栏多宽 */
  widths = () =>
    this.root
      .locator('ul[data-columns]')
      .first()
      .evaluate((list) =>
        getComputedStyle(list.closest('[data-dual-pair]') ?? list)
          .gridTemplateColumns.split(' ')
          .map((w) => Math.round(Number.parseFloat(w))),
      )
  /** 一共排成了几行 */
  rows = () => this.root.locator('li[data-card]').evaluateAll((list) => new Set(list.map((row) => Math.round(row.getBoundingClientRect().top))).size)
  details = (text: string) => this.get(ids.favorites.details, text)
  readonly items = this.get(ids.favorites.item)
  item = (text: string) => this.get(ids.favorites.item, text)
  /** 整行，朗读按钮也在里面 */
  row = (text: string) => this.page.locator('li').filter({ has: this.item(text) })
  speak = (text: string) => this.get(ids.favorites.itemSpeak, text)
  readonly add = this.get(ids.favorites.add)
  readonly reset = this.get(ids.favorites.reset)
  /** 标题旁边的来源。一项的名字写成 all、book:编号、from:own、by:谁、tag:编号 */
  readonly filter = {
    button: this.get(ids.favorites.filter),
    searchToggle: this.get(ids.favorites.filterSearchToggle),
    allTags: this.get(ids.favorites.filterTagAll),
    tagBack: this.get(ids.favorites.filterTagBack),
    panel: this.get(ids.favorites.filterPanel),
    searchSource: this.get(ids.favorites.searchSource),
    searchTag: this.get(ids.favorites.searchTag),
    option: (label: string) => this.get(ids.favorites.filterOption).filter({ hasText: label }),
    chips: this.get(ids.favorites.filterChip),
    chip: (label: string) => this.get(ids.favorites.filterChip).filter({ hasText: label }),
    reset: this.get(ids.favorites.filterReset),
    done: this.get(ids.favorites.filterDone),
  }
  /** 点开来源，选几样，再收起来 */
  async narrow(...labels: string[]) {
    await this.filter.button.click()
    for (const label of labels) await this.filter.option(label).click()
    await this.filter.done.click()
    await expect(this.filter.panel).toBeHidden()
  }
  readonly search = this.get(ids.favorites.search)
  readonly searchClear = this.get(partOf.clear(ids.favorites.search))
  readonly searchOpen = this.get(ids.favorites.searchOpen)
  readonly searchClose = this.get(ids.favorites.searchClose)
  /** 找几个字。手机上要先点开 */
  async find(words: string) {
    await this.search.or(this.searchOpen).first().waitFor()
    if (await this.searchOpen.isVisible()) await this.searchOpen.click()
    await this.search.fill(words)
  }
  /** 有的是在原句、笔记里找到的，列表里看不出来，写一句 */
  readonly hint = this.get(ids.favorites.hint)
  /** 宽的时候在列表右边，窄的时候占满画面 */
  readonly detail = {
    origins: this.get(ids.favorites.origin),
    root: this.get(ids.favorites.detail),
    back: this.get(ids.favorites.detailBack),
    close: this.get(ids.favorites.detailClose),
    count: this.get(ids.favorites.detailCount),
    previous: this.get(ids.favorites.detailPrevious),
    next: this.get(ids.favorites.detailNext),
    more: this.get(ids.favorites.detailMore),
    text: this.get(ids.favorites.detailText),
    flag: this.get(ids.favorites.detailFlag),
    meaning: this.get(ids.favorites.detailMeaning),
    speak: this.get(ids.favorites.detailSpeak),
    source: this.get(ids.favorites.detailSource),
    play: this.get(ids.favorites.detailPlay),
    toBook: this.get(ids.favorites.detailToBook),
    tags: this.get(ids.favorites.detailTag),
    tag: (name: string) => this.get(ids.favorites.detailTag, name),
    addTag: this.get(ids.favorites.detailAddTag),
    /** 以前查过、存着的别的意思和例句 */
    extra: this.get(ids.favorites.detailExtra),
    note: this.get(ids.favorites.noteText),
    write: this.get(ids.favorites.noteEdit),
    input: this.get(ids.favorites.noteInput),
  }
  /** 打开一条的详情 */
  async open(name: string) {
    await this.details(name).click()
    await expect(this.detail.root).toHaveAttribute('data-id', name)
  }
  /** 离开详情。在旁边的只有关闭，占满画面的只有返回 */
  async leave() {
    await this.detail.close.or(this.detail.back).click()
    await expect(this.detail.root).toHaveCount(0)
  }
  readonly none = this.get(ids.favorites.none)
  /** 没有找到时，拿这几个字去查 */
  readonly lookUp = this.get(ids.favorites.lookUp)
  readonly empty = this.get(ids.favorites.empty)
  kind = (v: 'all' | 'word' | 'sentence' | 'grammar') => this.get(ids.favorites.kind, v)
  /** 右键或长按一条时的菜单 */
  menuItem = (item: 'Copy' | 'Details' | 'Edit' | 'Remove' | 'Select') => this.get(ids.favorites[`menu${item}`])
  async menu(item: 'Select' | 'CopyAll' | 'Tags') {
    await this.get(ids.favorites.more).click()
    await this.get(ids.favorites[`menu${item}`]).click()
  }
  /** 也在“更多”里：只看自己的、清掉示例 */
  async samples(item: 'mine' | 'clearSamples') {
    await this.get(ids.favorites.more).click()
    await this.get(ids.favorites[item]).click()
  }
  readonly edit = {
    dialog: this.get(ids.favorites.editDialog),
    kind: (v: 'word' | 'sentence' | 'grammar') => this.get(ids.favorites.editKind, v),
    text: this.get(ids.favorites.editText),
    reading: this.get(ids.favorites.editReading),
    meaning: this.get(ids.favorites.editMeaning),
    usage: this.get(ids.favorites.editUsage),
    example: this.get(ids.favorites.editExample),
    extras: this.get(ids.favorites.extras),
    note: this.get(ids.favorites.editNote),
    hint: this.get(ids.favorites.editHint),
    save: this.get(ids.favorites.editSave),
    again: this.get(ids.favorites.editAgain),
    cancel: this.get(ids.favorites.editCancel),
  }
  readonly pick = {
    bar: this.get(ids.favorites.pickBar),
    all: this.get(ids.favorites.pickAll),
    count: this.get(ids.favorites.pickCount),
    notice: this.get(ids.favorites.pickNotice),
    tag: this.get(ids.favorites.pickTag),
    copy: this.get(ids.favorites.pickCopy),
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
