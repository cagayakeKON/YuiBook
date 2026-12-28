import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, hasLetters, phraseOf, type Sentence, sentenceDraft, spotsOf, useSettings, wordText } from '../../data/index.ts'
import { copyText, deviceKind, prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { hideScrollbar, radius, role, typeSize, visuallyHidden, wordColors } from '../../theme/index.ts'
import { Button, Floating, toast } from '../../ui/index.ts'
import { type Explaining, TroubleButtons, useAutoAsk, useExplain } from '../explain/index.ts'
import { useAsk } from '../lookup/index.ts'
import { player, SpeakButton } from '../player/index.ts'
import { SaveButton, useIsSaved, useToggleSaved } from '../saving/index.ts'
import { canSave, LookUpWord, Phrase, placeOf, readingOf, useWord, WordInSentence } from './parts.tsx'
import { type Box, type Placed, place, withRuby } from './placing.ts'
import { type Pointed, type ReaderState, reader, type Selection, useReader } from './store.ts'
import { readingArea } from './visible.ts'

const Root = styled(Floating)({
  zIndex: 6,
  width: 'max-content',
  minWidth: 248,
  maxWidth: 'min(520px,calc(100vw - 24px))',
  maxHeight: 'min(420px,var(--room,420px))',
  display: 'flex',
  flexDirection: 'column',
  padding: 8,
  borderRadius: radius.inner,
})
/** 还有下一条时，下面写还有几个，能点能滚。占这么高 */
const MORE = 44
const List = styled('div')({
  position: 'relative',
  minHeight: 0,
  display: 'flex',
  '& > ul': { flex: 1, minWidth: 0, overflow: 'hidden auto', overscrollBehavior: 'contain', ...hideScrollbar },
  '&[data-more] > ul': { maskImage: `linear-gradient(#000 calc(100% - ${MORE + 18}px),transparent calc(100% - ${MORE - 8}px))` },
  '& > button': { position: 'absolute', inset: 'auto 0 0', height: MORE, borderRadius: 0, background: 'none !important', fontSize: typeSize.caption },
})
const Item = styled('li')({
  padding: '8px 14px 10px',
  fontSize: typeSize.body,
  '--word-size': `${typeSize.titleMedium}px`,
  ...wordColors(),
  '& + li': { borderTop: `1px solid ${role('outline-variant')}` },
  minWidth: 0,
  overflowWrap: 'anywhere',
  '& > div > div:first-of-type > button': { marginRight: -12 },
})
const Foot = styled('div')({
  display: 'flex',
  alignItems: 'center',
  flex: 'none',
  gap: 2,
  paddingTop: 4,
  borderTop: `1px solid ${role('outline-variant')}`,
  '& .MuiButton-root': { flex: '1 1 auto', height: 'auto', minHeight: 44, minWidth: 44, whiteSpace: 'normal', lineHeight: '18px', padding: '4px 6px', fontSize: typeSize.bodySmall, gap: 6 },
})

function SelectedWord({ book, ex, word }: { book: Book; ex: Explaining; word: Word }) {
  const { t } = useTranslation('reader')
  const { s } = ex
  const text = wordText(s, word)
  const { draft, meaning } = useWord(book, s, word)
  return (
    <Item data-testid={ids.reader.selectionWord} data-id={text} data-at={word.at[0]} data-class={wordClass(word)}>
      <WordInSentence book={book} ex={ex} word={word} meaning={meaning} spots={spotsOf(s, [word])} action={canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}>
        <LookUpWord book={book} s={s} word={word} />
      </WordInSentence>
    </Item>
  )
}
/** 选中的字在这一句里的那几个词。用的是整句的解释，没有就去问整句 */
function TappedWord({ book, s, n, word, auto }: { book: Book; s: Sentence; n: number; word: Word; auto: boolean }) {
  const { meaning } = useWord(book, s, word)
  return <SelectedIn book={book} s={s} picked={[n]} near={auto && !meaning} tapped />
}

function SelectedIn({ book, s: stored, picked, near, tapped }: { tapped?: boolean; book: Book; s: Sentence; picked: readonly number[]; near: boolean }) {
  const { t } = useTranslation('explain')
  const ex = useExplain(book, stored, near ? 'look' : 'still')
  const { s, trouble } = ex
  const index = picked[0]
  const word = index === undefined ? undefined : stored.words[index]
  const gap = near && picked.length === 1 && word && !word.meaning && !isFunctionWord(word) && !phraseOf(stored, word) && hasLetters(wordText(stored, word))
  // 首查已经自带一次补词。只有打开时就缺词的旧解释才补查，失败或仍有缺口时等用户手动重试。
  const attempted = useRef<number | undefined>(undefined)
  const { gaps, retry } = ex
  useEffect(() => {
    if (!gap || attempted.current === index || book.explanationState) return
    if (stored.explained === 'no' || ex.asking || gaps) attempted.current = index
    if (gaps) retry()
  }, [gap, index, book.explanationState, stored.explained, ex.asking, gaps, retry])
  return (
    <>
      {picked.map((n, i) => {
        const word = s.words[n]
        if (!word) return null
        const phrase = !tapped && phraseOf(s, word)
        const before = s.words[picked[i - 1] ?? -1]
        return (
          <Fragment key={n}>
            {phrase && (!before || phraseOf(s, before) !== phrase) && (
              <Item>
                <Phrase book={book} s={s} phrase={phrase} />
              </Item>
            )}
            <SelectedWord book={book} ex={ex} word={word} />
          </Fragment>
        )
      })}
      {gap && gaps && (
        <Item>
          <Button testId={ids.explain.fill} size="small" onClick={retry}>
            {t('fill')}
          </Button>
        </Item>
      )}
      {near && trouble && (
        <Item data-trouble="" data-testid={ids.explain.trouble} data-id={trouble}>
          <div>
            <p>{t(`trouble.${trouble}`)}</p>
            <TroubleButtons trouble={trouble} onRetry={ex.retry} />
          </div>
        </Item>
      )}
    </>
  )
}

/** 选字的手柄：苹果的上面一个圆点、下面一个圆点，安卓的两个都挂在字下面。鼠标的箭头在它指的地方下面 */
function heldBy(at: Pointed | undefined, bottom: number, handles: boolean) {
  if (at?.by === 'mouse') return { above: 0, below: Math.max(0, Math.min(20, at.y + 18 - bottom)) }
  if (!handles) return { above: 0, below: 0 }
  return deviceKind() === 'android' ? { above: 0, below: 24 } : { above: 10, below: 12 }
}
/** 放在选中的字旁边，不盖住字、注音、手柄和鼠标。handles 是用手选的字，两头有手柄 */
function useFloatingPosition({ rects, at }: Pick<Selection, 'rects' | 'at'>, handles: boolean) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    let side: Placed['side'] | undefined
    const set = () => {
      const main = el.closest('main')
      const track = main?.querySelector<HTMLElement>('[data-reader-track]:not([inert])')
      const edge = main?.querySelector('[data-reader-aside]')?.getBoundingClientRect().left ?? innerWidth
      const view = window.visualViewport
      const screen = { left: 0, right: edge, top: view?.offsetTop ?? 0, bottom: (view?.offsetTop ?? 0) + (view?.height ?? innerHeight) }
      const area = { ...screen, ...(track ? readingArea(track) : {}) }
      // 先放开量一次，才知道全部有多高
      el.style.removeProperty('--room')
      const list = el.querySelector('ul')
      const height = el.offsetHeight
      const least = list ? height - list.offsetHeight + (list.firstElementChild?.getBoundingClientRect().height ?? 0) + (list.childElementCount > 1 ? MORE : 0) : height
      const width = el.offsetWidth
      const input = { rects, at, area, screen, width, height, least, side, held: heldBy(at, rects.at(-1)?.bottom ?? 0, handles) }
      const line = rects.find((r) => at && r.left - 6 <= at.x && r.right + 6 >= at.x && r.top - 6 <= at.y && r.bottom + 6 >= at.y) ?? rects.at(-1)
      const column = line && track ? textColumn(track, line) : undefined
      const to = place({ ...input, column })
      if (!to) return
      side = to.side
      el.style.setProperty('--room', `${to.room}px`)
      el.dataset.side = to.side
      el.style.left = `${to.left}px`
      el.style.top = `${to.top}px`
      // 选区在下半屏时把撤销提示放到书眉下，避免它盖住操作。
      el.toggleAttribute('data-reader-popup-low', to.top + Math.min(height, to.room) / 2 > innerHeight / 2)
    }
    set()
    // 意思填上以后会变大
    const watch = new ResizeObserver(set)
    watch.observe(el)
    window.addEventListener('resize', set)
    return () => {
      window.removeEventListener('resize', set)
      watch.disconnect()
    }
  }, [rects, at, handles])
  return root
}
/** 这一行在哪一栏正文里 */
function textColumn(track: HTMLElement, { left, right, top, bottom }: Box): Box | undefined {
  const [x, y] = [(left + right) / 2, (top + bottom) / 2]
  for (const p of track.querySelectorAll('[data-paragraph]')) for (const r of p.getClientRects()) if (r.left - 2 <= x && r.right + 2 >= x && r.top - 2 <= y && r.bottom + 2 >= y) return r
  return undefined
}

const Tools = styled(Root)({
  flexDirection: 'row',
  minWidth: 0,
  gap: 0,
  padding: 4,
  '& > button': { minWidth: 44, padding: '0 10px', minHeight: 44, gap: 5, fontSize: typeSize.caption, color: role('on-surface'), whiteSpace: 'nowrap' },
  '& .MuiButton-startIcon': { color: role('primary'), margin: 0 },
  '& button[aria-pressed=true]': { color: role('primary'), background: role('secondary-container') },
  // 窄的时候“更多”只留三个点，名字还念得出来
  '@media (max-width:480px)': { '& > [data-short]': { padding: 0, '& > .name': visuallyHidden } },
  '@media (max-width:360px)': { '& > button': { gap: 3, padding: '0 7px' } },
})

/** 轻点只标出这一句。需要解释时才创建解释请求。 */
export function SentenceActions({ book, target }: { book: Book; target: NonNullable<ReaderState['actions']> }) {
  const root = useFloatingPosition(target, false)
  const s = book.sentences[book.indexOf(target.id)]
  if (!s) return null
  return (
    <Tools ref={root} role="group" data-testid={ids.reader.actions}>
      <ActionButtons book={book} s={s} word={target.word} />
    </Tools>
  )
}

function ActionButtons({ book, s, word }: { book: Book; s: Sentence; word: number | null }) {
  const { t } = useTranslation(['reader', 'common'])
  const toggle = useToggleSaved()
  const draft = sentenceDraft(placeOf(book, s))
  const saved = useIsSaved(draft)
  const listen = () => {
    reader.quiet()
    const current = player.getState()
    const following = current.playing && current.bookId === book.id && !current.one
    player.playBook(book.id, s.index, following || useSettings.getState().tap === 'onward' ? {} : { one: true })
  }
  return (
    <>
      <Button
        testId={ids.reader.explain}
        icon="ask"
        onClick={() => {
          if (player.getState().playing) player.stop()
          reader.open(s.id, { near: word })
        }}
      >
        {t('actions.detail')}
      </Button>
      <Button testId={ids.reader.actionListen} icon="speak" onClick={listen}>
        {t('actions.listen')}
      </Button>
      <Button testId={ids.reader.save} icon="bookmark" pressed={saved} onClick={() => toggle(draft)}>
        {t(saved ? 'common:action.saved' : 'common:action.favorite')}
      </Button>
      <Button
        testId={ids.reader.actionMore}
        icon="more"
        data-short=""
        aria-haspopup="menu"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          reader.menu({ id: s.id, place: { x: box.left, y: box.bottom } })
        }}
      >
        <span className="name">{t('common:action.more')}</span>
      </Button>
    </>
  )
}

/** 选中的几个词。一屏放不下时写着下面还有几个，点一下往下翻 */
function Entries({ children }: { children: ReactNode }) {
  const { t } = useTranslation('reader')
  const list = useRef<HTMLUListElement>(null)
  const [below, setBelow] = useState(0)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const count = () => {
      const end = el.getBoundingClientRect().bottom
      // 滚到底了就不写。最后一条的下边和框的下边差不到一点
      const rest = el.scrollHeight - el.clientHeight - el.scrollTop > 8 ? [...el.children].filter((x) => x.getBoundingClientRect().bottom > end + 8).length : 0
      setBelow(rest)
    }
    count()
    const watch = new ResizeObserver(count)
    watch.observe(el)
    for (const x of el.children) watch.observe(x)
    el.addEventListener('scroll', count, { passive: true })
    return () => {
      watch.disconnect()
      el.removeEventListener('scroll', count)
    }
  }, [])
  return (
    <List data-more={below || undefined}>
      <ul ref={list}>{children}</ul>
      {below > 0 && (
        <Button testId={ids.reader.selectionMore} iconEnd="chevronDown" onClick={() => list.current?.scrollBy({ top: list.current.clientHeight - MORE - 20, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}>
          {t('selectionMore', { count: below })}
        </Button>
      )}
    </List>
  )
}

export function SelectionNote({ book, selection, onSentence }: { book: Book; selection: Selection; onSentence(): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const root = useFloatingPosition(selection, !selection.tapped && selection.at?.by === 'touch')
  const ask = useAsk()
  const auto = useAutoAsk(selection, book)
  const all = selection.words.flatMap(({ sentence, n }) => {
    const s = book.sentences[sentence]
    const word = s?.words[n]
    return s && word ? [{ s, n, word, text: wordText(s, word) }] : []
  })
  const content = all.filter((x) => !isFunctionWord(x.word) && hasLetters(x.text))
  const seen = new Set<string>()
  const list = (content.length ? content : all).filter(({ s, word, text }) => {
    const key = JSON.stringify([s.id, text, word.lemma, word.lemmaReading, word.pos, word.meaning, word.note])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const sentences = [...new Set(list.map((x) => x.s))]
  const many = all.length > 1
  /** 正好选了一个词。这里念选中的写法，词旁边的按钮念原形，两样一样时只留一个 */
  const one = !many && all[0]?.text === selection.text ? all[0] : null
  return (
    <Root ref={root} role="dialog" aria-label={t('selection')} data-testid={ids.reader.selection}>
      <Entries>{selection.tapped && one ? <TappedWord key={one.s.id} book={book} s={one.s} n={one.n} word={one.word} auto={auto} /> : sentences.map((s) => <SelectedIn key={s.id} book={book} s={s} near={auto && !many && !one?.word.meaning} picked={list.flatMap((x) => (x.s === s ? [x.n] : []))} />)}</Entries>
      {!selection.tapped && (
        <Foot>
          {one?.word.lemma !== selection.text && <SpeakButton testId={ids.reader.selectionSpeak} text={t('speakSelection')} clip={{ text: selection.text, lang: book.lang.code, ...(one ? { reading: readingOf(one.word, one.text) } : {}) }} />}
          {many && (
            <Button testId={ids.reader.selectionAsk} onClick={() => ask(selection.text, { bookId: book.id, sentenceId: selection.id })}>
              {t('explainPart')}
            </Button>
          )}
          {many && (
            <Button
              testId={ids.reader.selectionCopy}
              onClick={async () => {
                toast((await copyText(selection.text)) ? t('common:message.copied') : t('common:message.copyFailed'))
              }}
            >
              {t('actions.copy')}
            </Button>
          )}
          <Button testId={ids.reader.selectionSentence} onClick={onSentence}>
            {t('wholeSentence')}
          </Button>
        </Foot>
      )}
    </Root>
  )
}

/** 一个词自己的字从哪里到哪里，不算上面的注音 */
function rangeOf(word: HTMLElement): Range | null {
  const texts: Node[] = []
  const walker = document.createTreeWalker(word, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) if (walker.currentNode.parentElement?.tagName !== 'RT') texts.push(walker.currentNode)
  const [first] = texts
  const last = texts.at(-1)
  if (!first || !last) return null
  const own = document.createRange()
  own.setStart(first, 0)
  own.setEnd(last, last.textContent?.length ?? 0)
  return own
}
/** 正文里的选区，和它碰到的那几个词。只碰到一个字也算碰到这个词 */
function picking(root: HTMLElement): { range: Range; words: HTMLElement[] } | null {
  const picked = getSelection()
  if (!picked?.rangeCount || picked.isCollapsed) return null
  const range = picked.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  const words = [...root.querySelectorAll<HTMLElement>('[data-word]')].filter((el) => {
    const own = rangeOf(el)
    return !!own && range.compareBoundaryPoints(Range.START_TO_END, own) > 0 && range.compareBoundaryPoints(Range.END_TO_START, own) < 0
  })
  return { range, words }
}
/** 手指按下去的地方：按在哪个词上，那时已经选着的是哪一段 */
export interface Held {
  word: HTMLElement | null
  before: Range | null
}
export function heldAt(target: Element): Held {
  const picked = getSelection()
  return { word: target.closest<HTMLElement>('[data-word]'), before: picked?.rangeCount && !picked.isCollapsed ? picked.getRangeAt(0).cloneRange() : null }
}
/**
 * 长按选到的不到一个词时，换成手指按着的那个词。浮层里写的本来就是整个词的意思，标出来的字要和它一样。
 * 系统选到的常常只有一个字；安卓上按在字的右半边，选到的还是后面那个字，或者这个字的注音。
 * 之后拖手柄时没有 held，只往外补全，不缩小。碰到几个词时是用户自己拖的，不动它。
 */
export function completeWord(root: HTMLElement, held: Held | null): void {
  const now = picking(root)
  if (!now || now.words.length > 1) return
  const { range } = now
  const [touched] = now.words
  // 有一头没变，是在拖原来那一段的手柄，不是重新按了一个词
  const dragging = held?.before && (range.compareBoundaryPoints(Range.START_TO_START, held.before) === 0 || range.compareBoundaryPoints(Range.END_TO_END, held.before) === 0)
  const word = held?.word && !dragging && root.contains(held.word) ? held.word : touched
  const own = word && rangeOf(word)
  if (!own) return
  const beside = word !== touched
  const from = beside || range.compareBoundaryPoints(Range.START_TO_START, own) > 0 ? own : range
  const to = beside || range.compareBoundaryPoints(Range.END_TO_END, own) < 0 ? own : range
  if (from === range && to === range) return
  getSelection()?.setBaseAndExtent(from.startContainer, from.startOffset, to.endContainer, to.endOffset)
}
/** 手指或鼠标选中了哪些词 */
export function readSelection(root: HTMLElement, book: Book, pointed?: Pointed): Selection | null {
  const words = picking(root)?.words ?? []
  const [first] = words
  const last = words.at(-1)
  if (!first || !last) return null
  const at = (el: HTMLElement) => ({ sentence: Number(el.closest<HTMLElement>('[data-sentence]')?.dataset.sentence), n: Number(el.dataset.word) })
  const whole = document.createRange()
  whole.setStartBefore(first)
  whole.setEndAfter(last)
  const copy = whole.cloneContents()
  for (const rt of copy.querySelectorAll('rt')) rt.remove()
  const id = book.sentences[at(first).sentence]?.id
  if (!id) return null
  return {
    id,
    words: words.map(at),
    text: (copy.textContent ?? '').replace(/\s+/g, ' ').trim(),
    rects: withRuby(
      words.flatMap((w) => [...w.getClientRects()]).filter((r) => r.width > 1),
      words.flatMap((w) => [...w.querySelectorAll('rt')].flatMap((rt) => [...rt.getClientRects()])),
    ),
    at: pointed,
  }
}
export const clearSelection = (): void => getSelection()?.removeAllRanges()
export const closeSelection = (): void => {
  if (!useReader.getState().selection?.tapped) clearSelection()
  reader.quiet()
}
