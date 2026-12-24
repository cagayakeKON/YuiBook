import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { Fragment, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, hasLetters, phraseOf, type Sentence, wordText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { hideScrollbar, radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { BookText, Button, Floating } from '../../ui/index.ts'
import { type Explaining, TroubleButtons, useAutoAsk, useExplain } from '../explain/index.ts'
import { useAsk } from '../lookup/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { canSave, LookUpWord, Phrase, readingOf, useWord, WordLink, WordMeaning } from './parts.tsx'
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
  '& .word': { color: `var(--word, ${role('on-surface')})`, fontSize: typeSize.titleMedium, lineHeight: '30px', '& > b': { fontWeight: 600 } },
  '& small': { marginLeft: 10, fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') },
  '& p': { fontSize: typeSize.body, lineHeight: '24px' },
})
const Foot = styled('div')({ display: 'flex', alignItems: 'center', marginTop: 4, paddingTop: 4, borderTop: `1px solid ${role('outline-variant')}`, '& > .MuiButton-root': { height: 44, fontSize: typeSize.bodySmall } })

function SelectedWord({ book, ex, word }: { book: Book; ex: Explaining; word: Word }) {
  const { t } = useTranslation('reader')
  const { s } = ex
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
        <p>
          <WordMeaning ex={ex} book={book} word={word} meaning={meaning} />
        </p>
        <LookUpWord book={book} s={s} word={word} />
      </div>
      {canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
    </Item>
  )
}
/** 选中的字在这一句里的那几个词。用的是整句的解释，没有就去问整句 */
function SelectedIn({ book, s: stored, picked, near }: { book: Book; s: Sentence; picked: readonly number[]; near: boolean }) {
  const { t } = useTranslation('explain')
  const ex = useExplain(book, stored, near ? 'look' : 'still')
  const { s, trouble } = ex
  return (
    <>
      {picked.map((n, i) => {
        const word = s.words[n]
        if (!word) return null
        const phrase = phraseOf(s, word)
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
      {trouble && (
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

/** 选的跨了好几句时，只去问开头这么多句 */
const NEAR = 2
/** 选中一段文字：每个词都能当场收藏，也可以去问整段的意思 */
export function SelectionNote({ book, selection, onSentence }: { book: Book; selection: Selection; onSentence(): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const root = useRef<HTMLDivElement>(null)
  const ask = useAsk()
  const auto = useAutoAsk(selection, book)
  useLayoutEffect(() => {
    const el = root.current
    const { rects } = selection
    const first = rects[0]
    const last = rects.at(-1)
    if (!el || !first || !last) return
    const place = () => {
      const { offsetWidth: w, offsetHeight: h } = el
      const x = rects.length > 1 ? Math.min(...rects.map((r) => r.left)) : (first.left + first.right - w) / 2
      el.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, x))}px`
      el.style.top = `${last.bottom + h + 14 < innerHeight - 8 ? last.bottom + 8 : Math.max(10, first.top - h - 10)}px`
    }
    place()
    // 意思填上以后会变大
    const watch = new ResizeObserver(place)
    watch.observe(el)
    return () => watch.disconnect()
  }, [selection])
  const all = selection.words.flatMap(({ sentence, n }) => {
    const s = book.sentences[sentence]
    const word = s?.words[n]
    return s && word ? [{ s, n, word, text: wordText(s, word) }] : []
  })
  const content = all.filter((x) => !isFunctionWord(x.word) && hasLetters(x.text))
  const seen = new Set<string>()
  const list = (content.length ? content : all).filter((x) => !seen.has(x.text) && seen.add(x.text))
  const sentences = [...new Set(list.map((x) => x.s))]
  const many = all.length > 1
  /** 正好选了一个词：和点开这个词时念的是同一个 */
  const one = !many && all[0]?.text === selection.text ? all[0] : null
  return (
    <Root ref={root} role="dialog" aria-label={t('selection')} data-testid={ids.reader.selection}>
      <ul>
        {sentences.map((s, i) => (
          <SelectedIn key={s.id} book={book} s={s} near={auto && i < NEAR} picked={list.flatMap((x) => (x.s === s ? [x.n] : []))} />
        ))}
      </ul>
      <Foot>
        <SpeakButton testId={ids.reader.selectionSpeak} clip={{ text: selection.text, lang: book.lang.code, ...(one ? { reading: readingOf(one.word, one.text), unusual: !!one.word.dictionaryReading } : {}) }} />
        {many && (
          <Button testId={ids.reader.selectionAsk} onClick={() => ask(selection.text, { bookId: book.id, sentenceId: selection.id })}>
            {t('explainPart')}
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
