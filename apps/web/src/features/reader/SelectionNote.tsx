import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word, wordClass } from '@yuibook/shared'
import { Fragment, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, hasLetters, phraseOf, type Sentence, sentenceDraft, spotsOf, useSettings, wordText } from '../../data/index.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { hideScrollbar, radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { Button, Floating, toast } from '../../ui/index.ts'
import { type Explaining, TroubleButtons, useAutoAsk, useExplain } from '../explain/index.ts'
import { useAsk } from '../lookup/index.ts'
import { player, SpeakButton } from '../player/index.ts'
import { SaveButton, useIsSaved, useToggleSaved } from '../saving/index.ts'
import { canSave, LookUpWord, Phrase, placeOf, readingOf, useWord, WordInSentence } from './parts.tsx'
import { type ReaderState, reader, type Selection } from './store.ts'
import { readingArea } from './visible.ts'

const Root = styled(Floating)({
  zIndex: 6,
  width: 'max-content',
  minWidth: 248,
  maxWidth: 'min(520px,calc(100vw - 24px))',
  padding: 8,
  borderRadius: radius.inner,
  '& > ul': { maxHeight: 'min(264px,var(--room,264px))', overflow: 'hidden auto', overscrollBehavior: 'contain', ...hideScrollbar },
  '&::before': { content: '""', position: 'absolute', width: 12, height: 12, background: 'inherit', transform: 'rotate(45deg)', left: 'var(--point)', pointerEvents: 'none' },
  '&[data-side=below]::before': { top: -6 },
  '&[data-side=above]::before': { bottom: -6 },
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
  gap: 4,
  marginTop: 4,
  paddingTop: 4,
  borderTop: `1px solid ${role('outline-variant')}`,
  '& > .MuiButton-root': { flex: '1 1 auto', height: 'auto', minHeight: 44, minWidth: 44, whiteSpace: 'normal', lineHeight: '18px', padding: '4px 6px', fontSize: typeSize.bodySmall },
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

function useFloatingPosition(rects: Selection['rects']) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current
    const first = rects[0]
    const last = rects.at(-1)
    if (!el || !first || !last) return
    const place = () => {
      const track = el.closest('main')?.querySelector<HTMLElement>('[data-reader-track]:not([inert])')
      const area = track ? readingArea(track) : { top: 0, bottom: innerHeight }
      const below = area.bottom - last.bottom - 16
      const above = first.top - area.top - 16
      const after = below >= Math.min(el.offsetHeight, 312) || below >= above
      const target = after ? last : first
      const middle = (target.left + target.right) / 2
      const limit = track?.closest('main')?.querySelector('[data-reader-aside]')?.getBoundingClientRect().left ?? innerWidth
      const w = el.offsetWidth
      const left = Math.max(12, Math.min(limit - w - 12, middle - w / 2))
      el.style.setProperty('--room', `${Math.max(78, Math.max(below, above) - 78)}px`)
      el.style.setProperty('--point', `${Math.max(20, Math.min(w - 32, middle - left - 6))}px`)
      el.dataset.side = after ? 'below' : 'above'
      el.style.left = `${left}px`
      const top = after ? last.bottom + 10 : first.top - el.offsetHeight - 10
      const y = Math.max(area.top + 6, Math.min(area.bottom - el.offsetHeight - 6, top))
      el.style.top = `${y}px`
      // 选区在下半屏时把撤销提示放到书眉下，避免它盖住操作。
      el.toggleAttribute('data-reader-popup-low', y + el.offsetHeight / 2 > innerHeight / 2)
    }
    place()
    // 意思填上以后会变大
    const watch = new ResizeObserver(place)
    watch.observe(el)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      watch.disconnect()
    }
  }, [rects])
  return root
}

const Tools = styled(Root)({
  display: 'flex',
  minWidth: 0,
  gap: 0,
  padding: 4,
  '& > button': { minWidth: 44, padding: '0 10px', minHeight: 44, gap: 5, fontSize: typeSize.caption, color: role('on-surface'), whiteSpace: 'nowrap' },
  '& .MuiButton-startIcon': { color: role('primary'), margin: 0 },
  '& button[aria-pressed=true]': { color: role('primary'), background: role('secondary-container') },
  '@media (max-width:440px)': { '& > button': { padding: '0 7px' } },
  '@media (max-width:360px)': { '& > button': { gap: 2, padding: '0 5px', fontSize: typeSize.captionSmall } },
  '&:lang(en)': { '@media (max-width:410px)': { '& .MuiButton-startIcon': { display: 'none' } } },
})

/** 轻点只标出这一句。需要解释时才创建解释请求。 */
export function SentenceActions({ book, target }: { book: Book; target: NonNullable<ReaderState['actions']> }) {
  const root = useFloatingPosition(target.rects)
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
  const saved = useIsSaved(draft.id)
  const listen = () => {
    reader.quiet()
    const current = player.getState()
    const following = current.playing && current.bookId === book.id && !current.clips && !current.one
    player.playBook(book.id, s.index, following || useSettings.getState().tap === 'onward' ? {} : { one: true })
  }
  return (
    <>
      <Button
        testId={ids.reader.explain}
        icon="ask"
        onClick={() => {
          if (player.getState().playing) player.stop()
          reader.open(s.id, word)
        }}
      >
        {t('actions.detail')}
      </Button>
      <Button testId={ids.reader.actionListen} icon="speak" onClick={listen}>
        {t('actions.listen')}
      </Button>
      <Button testId={ids.reader.save} icon="bookmark" aria-pressed={saved} onClick={() => toggle(draft)}>
        {t(saved ? 'common:action.saved' : 'common:action.favorite')}
      </Button>
      <Button
        testId={ids.reader.actionMore}
        icon="more"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          reader.menu({ id: s.id, place: { x: box.left, y: box.bottom } })
        }}
      >
        {t('common:action.more')}
      </Button>
    </>
  )
}

export function SelectionNote({ book, selection, onSentence }: { book: Book; selection: Selection; onSentence(): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const root = useFloatingPosition(selection.rects)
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
      <ul>
        {sentences.map((s) => (
          <SelectedIn key={s.id} book={book} s={s} near={auto && !many && !one?.word.meaning} picked={list.flatMap((x) => (x.s === s ? [x.n] : []))} />
        ))}
      </ul>
      <Foot>
        {one?.word.lemma !== selection.text && <SpeakButton testId={ids.reader.selectionSpeak} clip={{ text: selection.text, lang: book.lang.code, ...(one ? { reading: readingOf(one.word, one.text), unusual: !!one.word.dictionaryReading } : {}) }} />}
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
