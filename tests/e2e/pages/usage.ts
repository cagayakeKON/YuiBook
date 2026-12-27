import { explainVersion, tokenHashOf } from '@yuibook/shared'
import type { AnswerRow, ExplainRow, SoundRow, UsageRow } from '@yuibook/web/src/data/index.ts'
import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

type Use = UsageRow['use']
const seed = (free: boolean) => {
  const sentence = { text: '雨が降る。', tokenHash: tokenHashOf([]) }
  return { free, ...sentence, version: explainVersion(sentence) }
}
/** 设置里的用量 */
export class Usage extends Base {
  readonly total = this.get(ids.settings.usageTotal)
  readonly chart = this.get(ids.settings.usageChart)
  readonly table = this.get(ids.settings.usageTableBox)
  /** 表格里选中的那一行 */
  readonly chosen = this.table.locator('[data-chosen]')
  readonly toggle = this.get(ids.settings.usageTable)
  readonly all = this.get(ids.settings.usageAll)
  readonly empty = this.get(ids.settings.usageEmpty)
  readonly stored = this.get(ids.settings.usageStored)
  readonly tidy = this.get(ids.settings.usageTidy)
  readonly shortcut = this.get(ids.settings.storedShortcut)
  readonly dialog = this.get(ids.settings.storedDialog)
  readonly cancel = this.get(ids.settings.storedCancel)
  readonly summary = this.get(ids.settings.storedSummary)
  readonly storedBook = this.get(ids.settings.storedBook)
  readonly storedOrder = this.get(ids.settings.storedOrder)
  storedKind = (id: 'explain' | 'speech') => this.get(ids.settings.storedKind, id)
  filterOption = (id: string) => this.get(partOf.option(ids.settings.storedBook), id)
  orderOption = (id: 'large' | 'small') => this.get(partOf.option(ids.settings.storedOrder), id)
  readonly rows = this.get(ids.settings.storedRow)
  readonly models = this.get(ids.settings.usageModel)
  readonly submit = this.get(ids.settings.storedSubmit)
  by = (v: 'money' | 'tokens') => this.get(ids.settings.usageBy, v)
  span = (v: 'week' | 'month' | 'year') => this.get(ids.settings.usageSpan, v)
  use = (u: Use) => this.get(ids.settings.usageUse, u)
  model = (id: string) => this.get(ids.settings.usageModel, id)
  book = (id: string) => this.get(ids.settings.usageBook, id)
  day = (id: string) => this.get(ids.settings.usageDay, id)
  /** 删掉一本书的解释或朗读。不属于哪本书的，不写是哪本 */
  discard = (kind: 'explain' | 'speech', book = '') => this.get(ids.settings.storedRemove, `${kind}/${book}`)

  /** 放进一年的用量、几本书的朗读和解释，不用真的去做。要在打开应用以后。free 时今天用过几次，都没花钱 */
  pretend = ({ free = false } = {}) =>
    this.page.evaluate(async ({ free, text, tokenHash, version }) => {
      const open = (name: string) =>
        new Promise<IDBDatabase>((done, fail) => {
          const r = indexedDB.open(name)
          r.onsuccess = () => done(r.result)
          r.onerror = () => fail(r.error)
        })
      const put = async (name: string, table: string, rows: unknown[]) => {
        const db = await open(name)
        const store = db.transaction(table, 'readwrite').objectStore(table)
        for (const row of rows) store.put(row)
        await new Promise((done) => (store.transaction.oncomplete = done))
        db.close()
      }
      const none = { requests: 0, input: 0, output: 0, cached: 0, reasoning: 0, seconds: 0, cost: 0, guessed: 0, reused: 0, savedCost: 0, savedTokens: 0 }
      const rows: UsageRow[] = []
      const today = new Date()
      const add = (ago: number, use: Use, model: string, bookId: string | null, more: Partial<UsageRow>) => {
        const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago)
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        rows.push({ id: [day, use, model, bookId ?? ''].join('|'), day, use, model, bookId, ...none, requests: 1, ...more })
      }
      if (free) {
        add(0, 'text', 'google/gemini-4-hydrogen', 'yume', { requests: 3, input: 6300, output: 2700 })
        return put('yuibook-usage', 'days', rows)
      }
      for (let ago = 0; ago < 200; ago++) {
        const n = (ago * 7919) % 11
        if (n > 7) continue
        const lines = 20 + n * 14
        add(ago, 'speech', 'google/gemini-3.8-flash-lite-tts', ago % 3 ? 'yume' : 'oz', { requests: lines, input: lines * 38, output: lines * 160, seconds: lines * 6.4, cost: lines * 0.00098, guessed: ago ? 0 : 3, reused: n * 5, savedCost: n * 0.005, savedTokens: n * 900 })
        if (n % 2) add(ago, 'speech', 'google/gemini-3.8-flash-lite-tts', null, { requests: n, input: n * 20, output: n * 40, seconds: n * 1.6, cost: n * 0.0003 })
        if (n > 3) add(ago, 'text', 'google/gemini-4-hydrogen', 'yume', { requests: n * 2, input: n * 2100, output: n * 900, cost: n * 0.0099 })
      }
      add(4, 'hear', 'nova-3', 'rasho', { requests: 18, seconds: 8130, cost: 0.587 })
      add(4, 'decide', 'google/gemini-decision-2', 'rasho', { requests: 64, input: 41_200, output: 380, cost: 0.0041 })
      await put('yuibook-usage', 'days', rows)
      const said = (key: string, seconds: number, cost: number): SoundRow => ({ key, lang: 'ja', voice: 'Sulafat', model: '', text: '', file: key, from: 0, to: seconds, input: 1, output: 1, cost, uses: 0, madeAt: 1 })
      await put('yuibook-content', 'sounds', [...Array.from({ length: 60 }, (_, i) => said(`s/yume/Sulafat/x${i}`, 900, 0.03)), ...Array.from({ length: 9 }, (_, i) => said(`s/oz/Sulafat/x${i}`, 400, 0.01)), said('w/ja/Sulafat/雨/', 1, 0.0002)])
      const explained = (n: number): ExplainRow => ({ key: `yume/zh-Hans/c009-${n}/${version}`, bookId: 'yume', native: 'zh-Hans', sentenceId: `c009-${n}`, text, tokenHash, translation: '下雨了。', structure: '', words: [], phrases: [], grammar: [], model: 'm', prompt: 1, flex: false, cost: 0.002, madeAt: 1 })
      await put(
        'yuibook-content',
        'explains',
        Array.from({ length: 120 }, (_, n) => explained(n)),
      )
      const card: AnswerRow = { key: 'c/zh-Hans/ja/x//', result: null, talks: [], model: 'm', cost: 0.005, madeAt: 1 }
      await put('yuibook-content', 'answers', [card])
    }, seed(free))
}
