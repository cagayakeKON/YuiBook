import { expect, type Locator } from '@playwright/test'
import { ids, partOf } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

/** 解释里的四样 */
type Part = 'words' | 'structure' | 'grammar' | 'note'
interface Opening extends Drawn {
  coverLeaves: boolean
  coverGrows: boolean
}
interface Drawn {
  state: string | undefined
  /** 一共画了几个词 */
  drawn: number
  /** 眼前的每个词在哪里 */
  words: Record<string, [number, number]>
}
export class Reader extends Base {
  readonly root = this.get(ids.reader.page)
  readonly missing = this.get(ids.reader.missing)
  readonly missingBack = this.get(ids.reader.missingBack)
  readonly back = this.get(ids.reader.back)
  // 竖屏详解保留正文和翻页位置。
  readonly text = this.get(ids.reader.text).last()
  readonly plate = this.get(ids.reader.plate).last()
  readonly plateTitle = this.get(ids.reader.plateTitle).last()
  readonly chapterPull = this.get(ids.reader.chapterPull)
  readonly scroller = this.get(ids.reader.scroller).last()
  readonly folio = this.get(ids.reader.folio)
  readonly previousPage = this.get(ids.reader.previousPage)
  readonly nextPage = this.get(ids.reader.nextPage)
  /** 一句，或者其中的一个词 */
  sentence = (id: string) => this.get(ids.reader.sentence, id).last()
  /** 正在念的那一句 */
  readonly spoken = this.get(ids.reader.sentence).and(this.page.locator('[data-on]'))
  /** 一句的原文，不算上面标的注音 */
  plain = (id: string) =>
    this.sentence(id).evaluate((e) => {
      const copy = e.cloneNode(true) as Element
      for (const rt of copy.querySelectorAll('rt')) rt.remove()
      return copy.textContent
    })
  word = (sentence: string, n: number) =>
    this.sentence(sentence)
      .getByTestId(ids.reader.word)
      .and(this.page.locator(`[data-id="${n}"]`))

  /** 选中一句里从第几个词到第几个词，像手指拖着选字那样 */
  async select(sentence: string, from: number, to: number) {
    await this.word(sentence, from).scrollIntoViewIfNeeded()
    const [first, last] = [await this.word(sentence, from).elementHandle(), await this.word(sentence, to).elementHandle()]
    await this.page.evaluate(
      ([a, b]) => {
        if (!a || !b) return
        a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))
        const range = document.createRange()
        range.setStartBefore(a)
        range.setEndAfter(b)
        getSelection()?.removeAllRanges()
        getSelection()?.addRange(range)
      },
      [first, last] as const,
    )
  }
  /**
   * 只选一句里的这几个字，不管词从哪里分开，像长按时系统自己选的那样。原文里没有的，就在注音里找。
   * on 是手指按着的字，系统选到的不一定是它；by 是用什么选的
   */
  async selectText(sentence: string, text: string, { on = text, by = 'touch' }: { on?: string; by?: 'touch' | 'mouse' } = {}) {
    await this.sentence(sentence).scrollIntoViewIfNeeded()
    await this.sentence(sentence).evaluate(
      (el, [wanted, pressed, pointerType]) => {
        const letters = { plain: [] as { node: Node; at: number }[], ruby: [] as { node: Node; at: number }[] }
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const node = walker.currentNode
          for (let at = 0; at < (node.textContent?.length ?? 0); at++) letters[node.parentElement?.closest('rt') ? 'ruby' : 'plain'].push({ node, at })
        }
        const find = (what: string) => {
          for (const all of [letters.plain, letters.ruby]) {
            const from = all
              .map(({ node, at }) => node.textContent?.[at])
              .join('')
              .indexOf(what)
            const [a, b] = [all[from], all[from + what.length - 1]]
            if (a && b) return { a, b }
          }
          throw new Error(`这一句里没有“${what}”`)
        }
        const finger = find(pressed).a.node.parentElement
        const { a, b } = find(wanted)
        finger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }))
        getSelection()?.setBaseAndExtent(a.node, a.at, b.node, b.at + 1)
        finger?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType }))
      },
      [text, on, by] as const,
    )
  }
  /** 选区里现在是哪几个字，不算注音 */
  pickedText = () =>
    this.page.evaluate(() => {
      const picked = getSelection()
      if (!picked?.rangeCount) return ''
      const copy = picked.getRangeAt(0).cloneContents()
      for (const rt of copy.querySelectorAll('rt')) rt.remove()
      return copy.textContent ?? ''
    })
  readonly selection = { note: this.get(ids.reader.selection), more: this.get(ids.reader.selectionMore), copy: this.get(ids.reader.selectionCopy), ask: this.get(ids.reader.selectionAsk), sentence: this.get(ids.reader.selectionSentence), words: this.get(ids.reader.selectionWord) }
  /** 从现在起，记下每次打开书的动画开始和放完时画了什么 */
  watchOpening() {
    return this.page.addInitScript(
      ({ root, word, sentence }) => {
        const look = () => {
          const page = document.querySelector<HTMLElement>(`[data-testid="${root}"]:not([data-closed] *)`)
          const words: Record<string, [number, number]> = {}
          for (const e of page?.querySelectorAll<HTMLElement>(`[data-testid="${word}"]`) ?? []) {
            const r = e.getClientRects()[0]
            const id = e.closest<HTMLElement>(`[data-testid="${sentence}"]`)?.dataset.id
            if (id && r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight) words[`${id}/${e.dataset.id}`] = [r.left, r.top]
          }
          return { state: page?.dataset.state, drawn: page?.querySelectorAll(`[data-testid="${word}"]`).length ?? 0, words }
        }
        const seen = { look, openings: [] as unknown[] }
        Object.assign(window, { seen })
        const start = document.startViewTransition.bind(document)
        document.startViewTransition = (update) => {
          const move = start(update)
          void move.ready.then(
            () => {
              if (!location.pathname.startsWith('/read/')) return
              const moving = document.getAnimations().map((a) => (a.effect instanceof KeyframeEffect ? a.effect.pseudoElement : null))
              const coverGrows = moving.includes('::view-transition-group(book)') && moving.includes('::view-transition-new(book)')
              seen.openings.push({ ...look(), coverGrows, coverLeaves: moving.includes('::view-transition-old(book)') })
            },
            () => {},
          )
          return move
        }
      },
      { root: ids.reader.page, word: ids.reader.word, sentence: ids.reader.sentence },
    )
  }
  /** 刚才打开时画了什么，和现在画着什么 */
  async opened(): Promise<{ first: Opening; now: Drawn }> {
    await expect(this.root).toHaveAttribute('data-state', 'ready')
    return this.page.evaluate(() => {
      const { look, openings } = (window as unknown as { seen: { look(): Drawn; openings: Opening[] } }).seen
      const first = openings.at(-1)
      if (!first) throw new Error('没有动画')
      return { first, now: look() }
    })
  }
  /** 眼前这一页上的字和图，按读的顺序。字写成 句子/第几个词，只算开头在这一页上的；图写成 块的编号 */
  onPage = (): Promise<string[]> =>
    this.scroller.evaluate(
      (track, { word, sentence }) => {
        const inside = (e: Element) => {
          const r = e.getClientRects()[0]
          return !!r && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1
        }
        return [...track.querySelectorAll<HTMLElement>(`[data-testid="${word}"], [data-block]`)].filter(inside).map((e) => (e.dataset.block !== undefined ? `#${e.dataset.block}` : `${e.closest<HTMLElement>(`[data-testid="${sentence}"]`)?.dataset.id}/${e.dataset.id}`))
      },
      { word: ids.reader.word, sentence: ids.reader.sentence },
    )
  /** 一章里所有的字和图，按读的顺序，写法和 onPage 一样。从存着的正文里取，不看画面 */
  inChapter = (chapter: string): Promise<string[]> =>
    this.page.evaluate(
      async ({ book, chapter }) => {
        const db = await new Promise<IDBDatabase>((done, fail) => {
          const open = indexedDB.open('yuibook-content')
          open.onsuccess = () => done(open.result)
          open.onerror = () => fail(open.error)
        })
        const text = await new Promise<{ sentences: { id: string; words: unknown[] }[]; blocks: { type: string; sentences?: string[] }[] }>((done, fail) => {
          const get = db.transaction('files').objectStore('files').get(`books/${book}/text/${chapter}.json`)
          get.onsuccess = () => done(get.result.data)
          get.onerror = () => fail(get.error)
        })
        db.close()
        return text.sentences.flatMap((s) => s.words.map((_, n) => `${s.id}/${n}`))
      },
      { book: new URL(this.page.url()).pathname.split('/').pop() ?? '', chapter },
    )
  /** 用键盘翻一页，等眼前换成别的 */
  async flip(to: 'ArrowRight' | 'ArrowLeft', before?: string[]): Promise<string[]> {
    const old = (before ?? (await this.onPage())).join()
    await this.page.keyboard.press(to)
    let now: string[] = []
    await expect
      .poll(
        async () => {
          now = await this.onPage()
          return now.join()
        },
        { intervals: [20, 40, 80], timeout: 5000 },
      )
      .not.toBe(old)
    return now
  }
  /** 眼前开头的第一句 */
  firstSentence = () =>
    this.page.evaluate(() => {
      const { words } = (window as unknown as { seen: { look(): Drawn } }).seen.look()
      return (
        Object.keys(words)
          .find((w) => w.endsWith('/0'))
          ?.slice(0, -2) ?? ''
      )
    })
  /** 手指在正文上横着划一下。release 是 false 时手指还按着，画面停在跟手的位置 */
  async swipe(to: 'left' | 'right', { by = 90, release = true } = {}) {
    await this.scroller.evaluate(
      async (el, { by, release }) => {
        const send = (type: string, clientX: number) => {
          const finger = [{ identifier: 1, clientX, clientY: 500 }]
          el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: type === 'touchend' ? [] : finger, changedTouches: finger }))
        }
        send('touchstart', 300)
        // 每一下隔开一点，像真的手指。挤在同一毫秒里就量不出有多快，会当成没有甩
        for (const part of [0.2, 0.5, 1]) {
          await new Promise((done) => setTimeout(done, 12))
          send('touchmove', 300 + by * part)
        }
        if (release) send('touchend', 300 + by)
      },
      { by: to === 'left' ? -by : by, release },
    )
  }
  /** 解释展开以后，画面一滚动，就告诉它字体刚刚装好 */
  fontsArriveWhileScrolling() {
    return this.scroller.evaluate((el, box) => {
      const go = () => {
        if (!document.querySelector(`[data-testid="${box}"]`)) return
        el.removeEventListener('scroll', go)
        document.fonts.dispatchEvent(new Event('loadingdone'))
      }
      el.addEventListener('scroll', go)
    }, ids.reader.analysis)
  }
  /** 翻页时一直往后翻，翻到看得见这一句。滚动时不用，点的时候会滚过去；兼容长章有界挂载 */
  async turnTo(sentence: string) {
    if ((await this.root.getAttribute('data-layout')) === 'scroll') return
    const width = this.page.viewportSize()?.width ?? 0
    for (let n = 0; n < 24; n++) {
      const target = this.word(sentence, 0)
      const box = (await target.count()) > 0 ? await target.boundingBox() : null
      if (box && box.x >= 0 && box.x < width) return
      const page = await this.folio.textContent()
      await this.page.keyboard.press('ArrowRight')
      await expect(this.folio).not.toHaveText(page ?? '')
      // 开着动画时，页码先变，字还在滑
      await this.root.evaluate((e) =>
        Promise.all(
          e
            .getAnimations({ subtree: true })
            .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
            .map((a) => a.finished.catch(() => undefined)),
        ),
      )
    }
  }
  /** 眼前右边那一页的第一句。只算第一个词没有断在两行上的 */
  async onRight(): Promise<string> {
    const id = await this.root.evaluate((root) => {
      const half = innerWidth / 2
      const right = (e: Element) => {
        const rects = e.querySelector('[data-word="0"]')?.getClientRects()
        return rects?.length === 1 && (rects[0]?.left ?? 0) > half && (rects[0]?.left ?? 0) < half * 2
      }
      return [...root.querySelectorAll('[data-sentence]')].find(right)?.getAttribute('data-id') ?? null
    })
    if (!id) throw new Error('右边没有句子')
    return id
  }
  /** 正文和解析之间的分界，可以拖 */
  readonly grip = this.get(ids.reader.grip)
  /** 解析的右边到窗口边上那条空隙里，露出来的是哪几句 */
  besideAnalysis = () =>
    this.analysis.evaluate((panel) => {
      const { right } = panel.getBoundingClientRect()
      const ids = new Set<string>()
      for (let x = right + 1; x < innerWidth; x += 2)
        for (let y = 0; y < innerHeight; y += 4) {
          const id = document.elementFromPoint(x, y)?.closest('[data-sentence]')?.getAttribute('data-id')
          if (id) ids.add(id)
        }
      return [...ids]
    })
  /** 眼前的字里，有哪些被别的东西盖住、点不到。看每个词第一行的正中间 */
  untappable = () =>
    this.root.evaluate((root) =>
      [...root.querySelectorAll('[data-word]')].flatMap((e) => {
        const r = e.getClientRects()[0]
        if (!r || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) return []
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return top?.closest('[data-word]') === e ? [] : [`${e.closest('[data-sentence]')?.getAttribute('data-id')} ${e.textContent}`]
      }),
    )
  readonly actions = this.get(ids.reader.actions)
  readonly explainAction = this.get(ids.reader.explain)
  /** 每个词离第一个词多远，只看排版。滚到哪里、翻到第几页都不影响 */
  wordPlaces() {
    return this.root.evaluate((e) => {
      const boxes = [...e.querySelectorAll('[data-run] [data-word]')].map((w) => w.getBoundingClientRect())
      return boxes.map((b) => `${Math.round(b.left - (boxes[0]?.left ?? 0))},${Math.round(b.top - (boxes[0]?.top ?? 0))}`)
    })
  }
  readonly listenAction = this.get(ids.reader.actionListen)
  readonly handle = this.get(ids.reader.sheetHandle)
  readonly nextSentence = this.get(ids.reader.sentenceNext)
  readonly previousSentence = this.get(ids.reader.sentencePrevious)
  readonly barToggle = this.get(ids.reader.barToggle)
  readonly quickPause = this.get(ids.reader.quickPause)
  async seeDetails(sentence: string, n = 0) {
    await this.word(sentence, n).click()
    await this.explainAction.click()
  }
  async openQuietly(sentence: string) {
    await this.turnTo(sentence)
    await this.seeDetails(sentence)
    await expect(this.root).toHaveAttribute('data-playback', 'paused')
  }
  /** 解释：横屏在右边，竖屏在下方 */
  readonly analysis = this.get(ids.reader.analysis)
  readonly feedback = this.get(ids.reader.readingTip)
  /** 词表里的一格，用这个词在原句里从第几个字开始找 */
  readonly cellAt = (at: number) => this.analysis.locator(`[data-at="${at}"]`)
  /** 词表里的一格，用书里的写法找，保留大小写和活用 */
  readonly cell = (text: string) => this.get(ids.reader.wordItem, text).or(this.get(ids.reader.particle, text)).first()
  readonly particles = this.get(ids.reader.particle)
  readonly cells = this.get(ids.reader.wordItem)
  readonly translation = this.get(ids.reader.translation)
  /** 译文很长时，它自己在这里面滚 */
  readonly translationBox = this.get(ids.reader.translationBox)
  /** 选中的那一格，助词和词组也算 */
  readonly picked = this.analysis.locator('[data-vocabulary] li[data-on]')
  /** 一格里用来选中它的那个按钮。点左上角，不碰右边的喇叭和查询、收藏 */
  tapCell = (cell: Locator) => cell.getByTestId(ids.reader.wordPick).click({ position: { x: 16, y: 22 } })
  /** 选中一格。已经选中就不动 */
  async pickWord(text: string) {
    const cell = this.cell(text)
    if (!(await cell.getAttribute('data-on'))) await this.tapCell(cell)
    await expect(cell).toHaveAttribute('data-on', 'true')
  }
  readonly note = this.get(ids.reader.note)
  /** 正在查、没有查到，和能按的按钮 */
  readonly explain = {
    asking: this.analysis.getByTestId(ids.explain.asking),
    trouble: (kind: string) => this.analysis.getByTestId(ids.explain.trouble).and(this.page.locator(`[data-id="${kind}"]`)),
    retry: this.analysis.getByTestId(ids.explain.retry),
    settings: this.analysis.getByTestId(ids.explain.settings),
  }
  /** 选中的词里去查询的按钮，用原形找 */
  wordLink = (lemma: string) => this.get(ids.reader.wordLink, lemma).filter({ visible: true }).first()
  readonly close = this.get(ids.reader.close)
  /** 面板最上面那一排的收藏，收的是整句。词和语法各有自己的 */
  readonly saveSentence = this.analysis.getByTestId(ids.reader.save).filter({ visible: true }).first()
  /** 念原形的按钮，用原形找 */
  speakWord = (lemma: string) => this.get(ids.reader.speakWord, lemma).filter({ visible: true }).first()
  /** 译文下面能滚的那一块。上下分开时是正看着的那一样 */
  readonly study = this.analysis.locator('[data-study]')
  scrolled = () => this.study.evaluate((e) => Math.round(e.scrollTop))
  scrollTo = (top: number) => this.study.evaluate((e, y) => e.scrollTo(0, y), top)
  /** 上下分开时的几个标签 */
  tab = (part: Part) => this.get(ids.reader.studyTab, part)
  /** 右边一栏里每一段的标题，点一下收起、展开 */
  readonly folds = { words: this.get(ids.reader.toggleWords), structure: this.get(ids.reader.toggleStructure), grammar: this.get(ids.reader.toggleGrammar), note: this.get(ids.reader.toggleNote) } satisfies Record<Part, Locator>
  /** 去看其中一样：上下分开时点标签，右边一栏里展开、滚过去 */
  async see(part: Part) {
    if (await this.tab(part).isVisible()) {
      await this.tab(part).click()
      await expect(this.tab(part)).toHaveAttribute('aria-selected', 'true')
      return
    }
    const fold = this.folds[part]
    await fold.scrollIntoViewIfNeeded()
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click()
    await expect(fold).toHaveAttribute('aria-expanded', 'true')
  }
  /** 右边一栏里词语排几栏 */
  columns = (n: 1 | 2) => this.get(ids.reader.wordColumns, String(n))
  readonly structureSource = this.get(ids.reader.structureSource)
  readonly structure = this.get(ids.reader.structure)
  /** 句子结构里说到的一段，用原文找 */
  structurePart = (text: string) => this.get(ids.reader.structurePart, text)
  readonly grammarItems = this.get(ids.reader.grammarItem)
  /** 语法旁边引的原文 */
  grammarHere = (text: string) => this.get(ids.reader.grammarHere, text)
  readonly noteText = this.get(ids.reader.noteText)
  readonly noteEdit = this.get(ids.reader.noteEdit)
  /** 正文里标出来的词，按第几个 */
  marked = (sentence: string) =>
    this.sentence(sentence)
      .locator('[data-word][data-on]')
      .evaluateAll((all) => all.map((e) => Number((e as HTMLElement).dataset.word)))
  /** 写着的笔记整个看得见 */
  noteFits = () => expect(this.note).toBeInViewport({ ratio: 0.9 })
  /** 词表里字和按钮叠在一起、写出格子外面的，写出是哪个词 */
  crowded = () =>
    this.analysis.evaluate((panel) => {
      const rows: string[] = []
      for (const cell of panel.querySelectorAll<HTMLElement>('[data-vocabulary] li')) {
        const whole = cell.getBoundingClientRect()
        const keys = [...cell.querySelectorAll('.sound svg, .acts svg, .kept')].map((e) => e.getBoundingClientRect())
        for (const e of cell.querySelectorAll('.reading, .lemma, .meaning, .form')) {
          const range = document.createRange()
          range.selectNodeContents(e)
          // 只给读屏软件的字也有位置，只是看不见
          const hidden = [...e.querySelectorAll('span')]
            .filter((x) => x.clientWidth === 1)
            .flatMap((x) => {
              range.selectNodeContents(x)
              return [...range.getClientRects()]
            })
          range.selectNodeContents(e)
          for (const r of range.getClientRects()) {
            if (r.width <= 1 || r.height <= 1 || hidden.some((h) => h.x === r.x && h.y === r.y && h.width === r.width)) continue
            if (r.left < whole.left - 1 || r.right > whole.right + 1 || r.bottom > whole.bottom + 1) rows.push(`${cell.dataset.id} 超出 ${e.className}`)
            if (keys.some((k) => r.left < k.right - 1 && r.right > k.left + 1 && r.top < k.bottom - 1 && r.bottom > k.top + 1)) rows.push(`${cell.dataset.id} 压住 ${e.className}`)
          }
        }
      }
      return rows
    })
  /** 从头看起：译文第一行看得见，第一个词就在下面，没有替用户选中哪一个 */
  async startsAtTop(sentence: string) {
    await expect(this.analysis).toHaveAttribute('data-id', sentence)
    await expect(this.translation).toBeInViewport()
    await expect(this.cells.first()).toBeInViewport({ ratio: 0.9 })
    await expect(this.picked).toHaveCount(0)
    expect(await this.scrolled()).toBe(0)
    expect(await this.translationBox.evaluate((e) => e.scrollTop)).toBe(0)
  }
  readonly listenOnce = this.get(ids.reader.listenOnce)
  async menu(item: 'Listen' | 'ListenOn' | 'Redo' | 'Explain' | 'Note' | 'Copy' | 'Edit' | 'Merge' | 'Delete') {
    await this.get(ids.reader.more).click()
    await this.get(ids.reader[`menu${item}`]).click()
  }
  readonly edit = {
    dialog: this.get(ids.reader.editDialog),
    text: this.get(ids.reader.editText),
    translation: this.get(ids.reader.editTranslation),
    merge: this.get(ids.reader.editMerge),
    remove: this.get(ids.reader.editDelete),
    split: this.get(ids.reader.splitPreview),
    words: this.get(ids.reader.editWords),
    meaning: (at: string) => this.get(ids.reader.editMeaning, at),
    save: this.get(ids.reader.editSave),
    cancel: this.get(ids.reader.editCancel),
  }
  /** 窄栏从齿轮的快捷操作进入查找与查询。 */
  private async tool(id: string) {
    const settings = this.get(ids.reader.settings)
    await expect(settings).toBeVisible()
    if (id !== ids.reader.settings && !(await this.get(id).isVisible())) await settings.click()
    await this.get(id).click()
  }
  /** 打开在书里找。再点一次就关上，阅读设置也一样 */
  openFind = () => this.tool(ids.reader.find)
  openSettings = () => this.tool(ids.reader.settings)
  /** 打开阅读设置里“点按与交互”那一页 */
  async openTapSettings() {
    await this.openSettings()
    await this.settings.tab('tap').click()
  }
  openLookUp = () => this.tool(ids.reader.lookUp)
  readonly find = {
    input: this.get(ids.reader.findInput),
    panel: this.get(ids.reader.findPanel),
    items: this.get(ids.reader.findItem),
    more: this.get(ids.reader.findMore),
    clear: this.get(partOf.clear(ids.reader.findInput)),
    close: this.get(ids.reader.findClose),
    item: (id: string) => this.get(ids.reader.findItem, id),
  }
  readonly settings = {
    panel: this.get(ids.reader.settingsPanel),
    search: (v: 'explain' | 'locate') => this.get(ids.reader.searchResult, v),
    size: this.get(ids.reader.size),
    reset: this.get(ids.reader.sizeReset),
    close: this.get(ids.reader.settingsClose),
    larger: this.get(ids.reader.larger),
    face: (v: 'serif' | 'sans') => this.get(ids.reader.face, v),
    paper: (v: 'light' | 'dark' | 'theme' | 'white') => this.get(ids.reader.paper, v),
    ruby: this.get(ids.reader.ruby),
    recut: this.get(ids.reader.recut),
    turning: (v: 'pages' | 'scroll') => this.get(ids.reader.turning, v),
    mode: (v: 'split' | 'peek' | 'card' | 'inline') => this.get(ids.reader.analysisMode, v),
    tab: (v: 'look' | 'color' | 'tap' | 'audio') => this.get(ids.reader.settingsTab, v),
    action: (v: 'actions' | 'word' | 'none' | 'listen' | 'explain' | 'both') => this.get(ids.reader.sentenceAction, v),
    bar: (v: 'always' | 'auto' | 'hidden') => this.get(ids.reader.barMode, v),
    tap: (v: 'onward' | 'once' | 'quiet') => this.get(ids.reader.tap, v),
  }
  /** 在阅读设置里选翻页或滚动，选完关上设置 */
  async turnBy(v: 'pages' | 'scroll') {
    await this.showHeader()
    await this.openSettings()
    await this.settings.turning(v).click()
    await expect(this.settings.turning(v)).toHaveAttribute('aria-pressed', 'true')
    await this.settings.close.click()
    await expect(this.settings.panel).toBeHidden()
  }
  /** 换成平时不用的那一种：横屏滚动，竖屏翻页。停在扉页上的话，再往后翻一次 */
  async turnOver({ leavePlate = false } = {}) {
    const { width, height } = this.page.viewportSize() ?? { width: 0, height: 0 }
    await this.turnBy(width > height ? 'scroll' : 'pages')
    const box = await this.plate.boundingBox()
    if (leavePlate && box && box.x > -width / 2 && box.y > -height / 2) await this.page.keyboard.press('ArrowRight')
  }
  /** 用鼠标滚轮滚，正数往下。鼠标放在正文中间，像人一样一格一格地滚 */
  async wheel(total: number, step = 120) {
    const box = await this.scroller.boundingBox()
    if (!box) throw new Error('没有正文')
    await this.page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2)
    for (let left = Math.abs(total); left > 0; left -= step) await this.page.mouse.wheel(0, Math.sign(total) * Math.min(step, left))
  }
  /** 一下子拖到这一章的几成处，像拖滚动条。在两帧之间拖，不然拖的那一帧浏览器还来不及告诉应用 */
  jumpTo = (part: number) =>
    this.scroller.evaluate(async (e, p) => {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 4)))
      e.scrollTop = e.scrollHeight * p
    }, part)
  /** 画着的是第几份到第几份正文，按书里的顺序 */
  drawn = () => this.scroller.evaluate((root) => [...root.querySelectorAll<HTMLElement>('article > [data-run]')].map((e) => Number(e.dataset.runIndex)))
  /** 等停稳：该补的补了、该收的收了，画着的不再变 */
  async rest(): Promise<number[]> {
    let last = ''
    await expect(async () => {
      const now = `${await this.drawn()} ${await this.scroller.evaluate((e) => e.scrollTop)}`
      const same = now === last
      last = now
      expect(same).toBe(true)
    }).toPass({ intervals: [400], timeout: 15_000 })
    return this.drawn()
  }
  /** 从现在起，每画出一帧看一次眼前：有没有空着没画的地方，最多同时画着几份 */
  watchBlank = () =>
    this.scroller.evaluate((root) => {
      const seen = { blank: 0, most: 0 }
      Object.assign(window, { blanks: seen })
      const look = () => {
        const area = root.getBoundingClientRect()
        const empty = [...root.querySelectorAll('article > .spacer')].some((e) => {
          const r = e.getBoundingClientRect()
          return r.bottom > area.top + 1 && r.top < area.bottom - 1
        })
        if (empty) seen.blank++
        seen.most = Math.max(seen.most, root.querySelectorAll('article > [data-run]').length)
      }
      // 这一帧画好以后再看，不然会看到还没有补上的样子
      const frame = () => {
        setTimeout(look, 0)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  blanks = () => this.page.evaluate(() => (window as unknown as { blanks: { blank: number; most: number } }).blanks)
  /** 眼前的句子里靠中间的一句，和它里面一个没有断行的词 */
  async inMiddle(): Promise<{ id: string; word: number }> {
    const found = await this.scroller.evaluate((root) => {
      const area = root.getBoundingClientRect()
      const middle = area.top + area.height / 2
      const words = [...root.querySelectorAll<HTMLElement>('[data-sentence] [data-word]')].flatMap((e) => {
        const [r, more] = e.getClientRects()
        return r && !more && r.top > area.top + 80 && r.bottom < area.bottom - 80 ? [{ e, far: Math.abs(r.top - middle) }] : []
      })
      const { e } = words.sort((a, b) => a.far - b.far)[0] ?? {}
      return e ? { id: e.closest<HTMLElement>('[data-sentence]')?.dataset.id ?? '', word: Number(e.dataset.word) } : null
    })
    if (!found?.id) throw new Error('眼前没有句子')
    return found
  }
  /** 往下滚时：露出来最多的是哪张图、它离正文区顶上多远，旁边有没有字 */
  artInView = () =>
    this.scroller.evaluate((root) => {
      const area = root.getBoundingClientRect()
      const shown = (e: Element) => {
        const r = e.getBoundingClientRect()
        return Math.min(area.bottom, r.bottom) - Math.max(area.top, r.top)
      }
      const [art] = [...root.querySelectorAll<HTMLElement>('[data-block]')].filter((e) => shown(e) > 0).sort((a, b) => shown(b) - shown(a))
      return { block: art?.dataset.block ?? '', top: art ? Math.round(art.getBoundingClientRect().top - area.top) : Number.NaN, words: [...root.querySelectorAll('[data-sentence]')].some((e) => shown(e) > 0) }
    })
  /** 往下滚的长章里连着两张整页的图：先去图前面的那一句，再滚到眼前只有图、后一张露得多。返回后一张 */
  async scrollToPair(before: string): Promise<string> {
    await this.openFind()
    await this.find.input.fill(before)
    await this.find.items.first().click()
    await expect(this.find.panel).toBeHidden()
    // 手机上解析会盖住下半边，看得见的就不是后一张了
    if (await this.analysis.isVisible()) await this.close.click()
    await this.rest()
    // 自己跳过去以后的一小会儿，滚动不算人滚的
    await this.page.waitForTimeout(1000)
    await this.scroller.evaluate((root) => {
      const area = root.getBoundingClientRect()
      const [, second] = [...root.querySelectorAll<HTMLElement>('[data-block]')].slice(-2)
      if (second) root.scrollTop += second.getBoundingClientRect().bottom - area.bottom
    })
    await this.showHeader()
    await this.rest()
    const { block, words } = await this.artInView()
    expect(words).toBe(false)
    return block
  }
  /** 正文一行多宽 */
  lineWidth = () => this.scroller.evaluate((root) => [...root.querySelectorAll<HTMLElement>('article [data-paragraph][data-style="body"]')].at(0)?.getBoundingClientRect().width ?? 0)
  /** 眼前整句都看得见的第一句 */
  async firstInView() {
    const id = await this.get(ids.reader.sentence).evaluateAll(
      (all) =>
        all
          .find((e) => {
            const r = e.getBoundingClientRect()
            return r.left >= 0 && r.right <= innerWidth && r.top > 0 && r.bottom < innerHeight
          })
          ?.getAttribute('data-id') ?? null,
    )
    if (!id) throw new Error('眼前没有整句')
    return id
  }
  /** 一个词离屏幕顶上多远 */
  async topOf(sentence: string, n: number) {
    return (await this.word(sentence, n).boundingBox())?.y ?? Number.NaN
  }
  readonly contents = {
    open: this.get(ids.reader.contents),
    panel: this.get(ids.reader.contentsPanel),
    item: (chapter: string) => this.get(ids.reader.contentsItem, chapter),
    prepare: (chapter: string) => this.get(ids.reader.contentsPrepare, chapter),
  }
  /** 顶上的书签按钮，和目录旁边的那一页 */
  readonly bookmarks = {
    toggle: this.get(ids.reader.bookmark),
    tab: this.get(ids.reader.contentsTab, 'bookmarks'),
    items: this.get(ids.reader.bookmarkItem),
    item: (id: string) => this.get(ids.reader.bookmarkItem, id),
    remove: (id: string) => this.get(ids.reader.bookmarkRemove, id),
    empty: this.get(ids.reader.bookmarksEmpty),
  }
  /** 打开这本书的书签。只有一章的书没有目录，点开就是 */
  async openBookmarks() {
    await this.showHeader()
    await this.contents.open.click()
    if (await this.bookmarks.tab.isVisible()) await this.bookmarks.tab.click()
  }
  readonly preparing = this.get(ids.reader.preparing)
  readonly picture = { glyph: this.get(ids.reader.inlineGlyph), inline: this.get(ids.reader.inlinePicture), open: this.get(ids.reader.pictureOpen), dialog: this.get(ids.reader.pictureDialog), zoom: this.get(ids.reader.pictureZoom), close: this.get(ids.reader.pictureClose) }
  /** 从目录去某一章 */
  async goTo(chapter: string) {
    await this.showHeader()
    await this.contents.open.click()
    await this.contents.item(chapter).click()
    await expect(this.text).toHaveAttribute('data-id', chapter)
  }
  /** 竖屏往下读时，上面的按钮会收起来，往回滚一点才出来 */
  async showHeader() {
    if ((await this.root.getAttribute('data-layout')) === 'scroll') await this.scroller.evaluate((el) => el.scrollBy(0, -80))
  }
  /** 开关后台播放：在“声音”那一块里 */
  async playInBackground(on = true) {
    await this.openAudioSettings()
    await this.sound.background.setChecked(on)
    await this.settings.close.click()
    await expect(this.settings.panel).toBeHidden()
  }
  async openAudioSettings() {
    if (!(await this.settings.panel.isVisible())) {
      await this.showHeader()
      await this.openSettings()
    }
    await this.settings.tab('audio').click()
    await expect(this.sound.background).toBeVisible()
  }
  readonly sound = {
    bar: this.get(ids.sound.bar),
    toggle: this.get(ids.sound.toggle),
    next: this.get(ids.sound.next),
    open: this.get(ids.sound.source),
    panel: this.get(ids.sound.panel),
    close: this.get(ids.sound.panelClose),
    practice: (v: 'normal' | 'loop' | 'gap') => this.get(ids.sound.practice, v),
    background: this.get(ids.sound.backgroundSwitch),
    previous: this.get(ids.sound.previous),
    rail: this.get(ids.sound.rail),
    clock: this.get(ids.sound.time),
    total: this.get(ids.sound.total),
    previewTime: this.get(ids.sound.previewTime),
    rate: this.get(ids.sound.rate),
    rateOption: (rate: number) => this.get(ids.sound.rateOption, String(rate)),
    voice: (v: 'recording' | 'ai') => this.get(ids.sound.voice, v),
    pickVoice: this.get(ids.sound.voicePick),
    setup: this.get(ids.sound.speechSetup),
    chapter: this.get(ids.sound.speechChapter),
    upload: this.get(ids.sound.upload),
    replace: this.get(ids.sound.replace),
    save: this.get(ids.sound.save),
    remove: this.get(ids.sound.remove),
    correct: this.get(ids.sound.correct),
    /** 快捷面板里去“声音与朗读”的入口 */
    settings: this.get(ids.sound.settings),
  }
  /** 从声音面板打开别的窗口时，面板会先收起来，要看结果就再打开 */
  async showBar() {
    if (await this.sound.bar.isVisible()) return
    await this.showHeader()
    await this.barToggle.click()
    await expect(this.sound.bar).toBeVisible()
  }
  async toggleSound() {
    await this.showBar()
    await this.sound.toggle.click()
  }
  async openSound() {
    if (!(await this.sound.panel.isVisible())) {
      await this.showBar()
      await this.sound.open.click()
    }
    await expect(this.sound.panel).toBeVisible()
  }
  /** 在阅读设置里选点一句时怎么读，选完关上 */
  async tapTo(v: 'onward' | 'once' | 'quiet') {
    await this.showHeader()
    await this.openTapSettings()
    const choice = this.settings.action(v === 'quiet' ? 'explain' : 'both')
    await choice.click()
    await expect(choice.getByRole('radio')).toBeChecked()
    if (v !== 'quiet') {
      await this.settings.tap(v).click()
      await expect(this.settings.tap(v)).toHaveAttribute('aria-pressed', 'true')
    }
    await this.settings.close.click()
    await expect(this.settings.panel).toBeHidden()
  }
  readonly correction = {
    root: this.get(ids.sound.correction),
    line: (id: string) => this.get(ids.sound.line, id),
    earlier: (id: string) => this.get(ids.sound.line, id).getByTestId(ids.sound.earlier),
    later: (id: string) => this.get(ids.sound.line, id).getByTestId(ids.sound.later),
    info: this.get(ids.sound.lineInfo),
    reset: this.get(ids.sound.correctionReset),
    resetLine: this.get(ids.sound.resetLine),
    shift: this.get(ids.sound.correctionShift),
    back: this.get(ids.sound.correctionBack),
  }
  readonly clearFind = this.get(partOf.clear(ids.reader.findInput))
}
