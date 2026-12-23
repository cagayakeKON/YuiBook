import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Sentence, wordText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { hideScrollbar, radius, role, wordColors } from '../../theme/index.ts'
import { BookText, Button, Floating } from '../../ui/index.ts'
import { useAsk } from '../lookup/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { readingOf, useWord, WordLink } from './parts.tsx'
import { reader, type Selection } from './store.ts'

const Root = styled(Floating)({
  zIndex: 6,
  width: 'max-content',
  minWidth: 248,
  maxWidth: 'min(520px,calc(100vw - 24px))',
  padding: 8,
  borderRadius: radius.inner,
  '& > ul': { maxHeight: 264, overflow: 'auto', ...hideScrollbar },
})
const Item = styled('li')({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 2px 8px 14px',
  ...wordColors(),
  '& + li': { borderTop: `1px solid ${role('outline-variant')}` },
  '& > div': { flex: 1 },
  '& .word': { color: `var(--word, ${role('on-surface')})`, fontSize: 21, lineHeight: '30px', '& > b': { fontWeight: 600 } },
  '& small': { marginLeft: 10, fontSize: 14, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') },
  '& p': { fontSize: 16, lineHeight: '24px' },
})
const Foot = styled('div')({ display: 'flex', alignItems: 'center', marginTop: 4, paddingTop: 4, borderTop: `1px solid ${role('outline-variant')}`, '& > .MuiButton-root': { height: 44, fontSize: 15 } })

function SelectedWord({ book, s, word }: { book: Book; s: Sentence; word: Word }) {
  const { t } = useTranslation('reader')
  const text = wordText(s, word)
  const { draft, meaning } = useWord(book, s, word)
  const reading = readingOf(word, text)
  return (
    <Item data-testid={ids.reader.selectionWord} data-id={text} data-class={wordClass(word)}>
      <div>
        <WordLink className="word" book={book} s={s} word={word} text={text} />
        {reading && (
          <BookText as="small" lang={book.lang}>
            {reading}
          </BookText>
        )}
        <p>{meaning || t('unknownWord')}</p>
      </div>
      {word.meaning && !isFunctionWord(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
    </Item>
  )
}

/** 选中一段文字：每个词都能当场收藏，也可以去问整段的意思 */
export function SelectionNote({ book, selection, onSentence }: { book: Book; selection: Selection; onSentence(): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const root = useRef<HTMLDivElement>(null)
  const ask = useAsk()
  useLayoutEffect(() => {
    const el = root.current
    const { rects } = selection
    const first = rects[0]
    const last = rects.at(-1)
    if (!el || !first || !last) return
    const { offsetWidth: w, offsetHeight: h } = el
    const x = rects.length > 1 ? Math.min(...rects.map((r) => r.left)) : (first.left + first.right - w) / 2
    el.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, x))}px`
    el.style.top = `${last.bottom + h + 14 < innerHeight - 8 ? last.bottom + 8 : Math.max(10, first.top - h - 10)}px`
  }, [selection])
  const all = selection.words.flatMap(({ sentence, n }) => {
    const s = book.sentences[sentence]
    const word = s?.words[n]
    return s && word ? [{ s, word, text: wordText(s, word) }] : []
  })
  const content = all.filter((x) => !isFunctionWord(x.word))
  const seen = new Set<string>()
  const list = (content.length ? content : all).filter((x) => !seen.has(x.text) && seen.add(x.text))
  const many = all.length > 1
  /** 正好选了一个词：和点开这个词时念的是同一个 */
  const one = !many && all[0]?.text === selection.text ? all[0] : null
  return (
    <Root ref={root} role="dialog" aria-label={t('selection')} data-testid={ids.reader.selection}>
      <ul>
        {list.map((x) => (
          <SelectedWord key={x.text} book={book} s={x.s} word={x.word} />
        ))}
      </ul>
      <Foot>
        <SpeakButton testId={ids.reader.selectionSpeak} clip={{ text: selection.text, lang: book.lang.code, ...(one ? { reading: readingOf(one.word, one.text), unusual: !!one.word.dictionaryReading } : {}) }} />
        {(many || !all[0]?.word.meaning) && (
          <Button testId={ids.reader.selectionAsk} onClick={() => ask(selection.text)}>
            {many ? t('explainPart') : t('explainWord')}
          </Button>
        )}
        <Button testId={ids.reader.selectionSentence} onClick={onSentence}>
          {t('wholeSentence')}
        </Button>
      </Foot>
    </Root>
  )
}

/** 手指或鼠标选中了哪些词 */
export function readSelection(root: HTMLElement, book: Book): Selection | null {
  const picked = getSelection()
  if (!picked?.rangeCount || picked.isCollapsed) return null
  const range = picked.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  const words = [...root.querySelectorAll<HTMLElement>('[data-word]')].filter((el) => {
    const texts: Node[] = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (walker.currentNode.parentElement?.tagName !== 'RT') texts.push(walker.currentNode)
    const [first] = texts
    const last = texts.at(-1)
    if (!first || !last) return false
    const own = document.createRange()
    own.setStart(first, 0)
    own.setEnd(last, last.textContent?.length ?? 0)
    return range.compareBoundaryPoints(Range.START_TO_END, own) > 0 && range.compareBoundaryPoints(Range.END_TO_START, own) < 0
  })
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
    rects: [...range.getClientRects()].filter((r) => r.width > 1).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
  }
}
export const clearSelection = (): void => getSelection()?.removeAllRanges()
export const closeSelection = (): void => {
  clearSelection()
  reader.quiet()
}
