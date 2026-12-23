import { ids } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

export class Lookup extends Base {
  readonly root = this.get(ids.lookup.page)
  readonly sheet = this.get(ids.lookup.sheet)
  readonly home = this.get(ids.lookup.home)
  readonly input = this.get(ids.lookup.input)
  readonly submit = this.get(ids.lookup.submit)
  readonly imageFile = this.file(ids.lookup.file)
  readonly result = this.get(ids.lookup.result)
  readonly meaning = this.get(ids.lookup.meaning)
  readonly error = this.get(ids.lookup.error)
  readonly write = this.get(ids.lookup.write)
  readonly save = this.get(ids.lookup.save)
  readonly toBook = this.get(ids.lookup.toBook)
  readonly back = this.get(ids.lookup.back)
  readonly close = this.get(ids.lookup.close)
  readonly places = this.get(ids.lookup.place)
  readonly answers = this.get(ids.lookup.answer)
  readonly suggestions = this.get(ids.lookup.suggestion)
  readonly question = this.get(ids.lookup.question)
  readonly askMore = this.get(ids.lookup.askMore)
  readonly historyItems = this.get(ids.lookup.history)
  readonly historyClear = this.get(ids.lookup.historyClear)
  history = (query: string) => this.get(ids.lookup.history, query)
  historyRemove = (query: string) => this.get(ids.lookup.historyRemove, query)
  example = (kind: 'word' | 'phrase' | 'sentence' | 'image') => this.get(ids.lookup.example, kind)
  part = (n: number) => this.get(ids.lookup.part, String(n))
  readonly partDetail = this.get(ids.lookup.partDetail)
  async ask(query: string) {
    await this.input.fill(query)
    await this.submit.click()
  }
}
