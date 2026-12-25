import { expect } from '@playwright/test'
import { ids } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Lookup extends Base {
  readonly root = this.get(ids.lookup.page)
  readonly sheet = this.get(ids.lookup.sheet)
  readonly home = this.get(ids.lookup.home)
  readonly quote = this.get(ids.lookup.quote)
  readonly input = this.get(ids.lookup.input)
  readonly zoom = this.get(ids.lookup.zoom)
  readonly enlarged = this.get(ids.lookup.enlarged)
  readonly zoomClose = this.get(ids.lookup.zoomClose)
  readonly alternate = (code: string) => this.get(ids.lookup.alternative, code)
  readonly language = this.get(ids.lookup.language)
  readonly submit = this.get(ids.lookup.submit)
  readonly imageFile = this.file(ids.lookup.file)
  readonly result = this.get(ids.lookup.result)
  readonly meaning = this.get(ids.lookup.meaning)
  readonly error = this.get(ids.lookup.error)
  readonly retry = this.get(ids.lookup.retry)
  readonly write = this.get(ids.lookup.write)
  readonly save = this.get(ids.lookup.save)
  /** 回到书里那一句。手机上在“更多”里 */
  async toBook() {
    const button = this.get(ids.lookup.toBook)
    const menu = this.get(ids.lookup.more)
    await expect(menu).toBeEnabled()
    if (await button.isVisible()) return button.click()
    await menu.click()
    await this.get(ids.lookup.menuToBook).click()
  }
  readonly back = this.get(ids.lookup.back)
  readonly close = this.get(ids.lookup.close)
  /** 离开详情。宽屏的旁栏只有关闭，整屏的只有返回 */
  async leave() {
    await this.close.or(this.back).first().click()
  }
  readonly places = this.get(ids.lookup.place)
  /** 句子里点开的那个词，再往里看它的详情 */
  readonly partOpen = this.get(ids.lookup.partOpen)
  readonly answers = this.get(ids.lookup.answer)
  /** 查询里的几种意思。书里点开的词也列着同样的几条，不算 */
  readonly senses = this.page.locator(`[data-testid="${ids.lookup.sense}"]:not([data-testid="${ids.reader.wordDetail}"] *)`)
  readonly detail = this.get(ids.lookup.detail)
  readonly more = this.get(ids.lookup.more)
  readonly redo = this.get(ids.lookup.menuRedo)
  readonly answerRemove = this.get(ids.lookup.answerRemove)
  readonly suggestions = this.get(ids.lookup.suggestion)
  readonly question = this.get(ids.lookup.question)
  readonly askMore = this.get(ids.lookup.askMore)
  readonly historyItems = this.get(ids.lookup.history)
  readonly historyClear = this.get(ids.lookup.historyClear)
  readonly historyAll = this.get(ids.lookup.historyAll)
  readonly historyEmpty = this.get(ids.lookup.historyEmpty)
  readonly historyView = this.get(ids.lookup.historyView)
  history = (query: string) => this.get(ids.lookup.history, query)
  historyRemove = (query: string) => this.get(ids.lookup.historyRemove, query)
  example = (kind: 'word' | 'phrase' | 'sentence' | 'image') => this.get(ids.lookup.example, kind)
  part = (n: number) => this.get(ids.lookup.part, String(n))
  readonly partDetail = this.get(ids.lookup.partDetail)
  readonly partSpeak = this.get(ids.lookup.partSpeak)
  readonly tokenSpeak = this.get(ids.lookup.tokenSpeak)
  readonly speak = this.get(ids.lookup.speak)
  /** 两台设备上的笔记不一样时，并排的两份 */
  readonly note = this.get(ids.lookup.note)
  readonly twoNotes = this.get(ids.lookup.twoNotes)
  useNote = (which: 'late' | 'early') => this.get(ids.lookup.useNote, which)
  readonly joinNotes = this.get(ids.lookup.joinNotes)
  async ask(query: string) {
    await this.input.fill(query)
    await this.submit.click()
  }
}
