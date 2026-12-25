import { type CSSObject, styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type FavoriteDraft, phraseDraft, phraseOf, type Sentence } from '../../data/index.ts'
import { useWordTables } from '../../engine/text/facts.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize, visuallyHidden, wordColors } from '../../theme/index.ts'
import { BookText, Icon, IconButton, ShortTerm } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { SaveButton, useIsSaved } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordForm, WordTags } from '../word/index.ts'
import { type Listed, listed } from './listed.ts'
import { canSave, ParticleName, placeOf, useOpenWord, useWord, WordMeaning } from './parts.tsx'
import { reader } from './store.ts'
import { arrange, type Natural, type Room, type Shape } from './study.ts'
import { useFontsVersion } from './useViewport.ts'

/**
 * 词表两种排法共用的：列哪些词、选中哪一个、每一格的朗读、收藏和查询。
 * 怎么排在 SideVocabulary（右边一栏）和 SplitVocabulary（上下分开）里，各写各的。
 */
export interface VocabularyProps {
  book: Book
  ex: Explaining
  /** 选中的词是第几个；选中的是词组时，它从第几个字开始 */
  word: number | null
  phrase: number | null
}
type Phrase = NonNullable<Sentence['phrases']>[number]
export type Entry = { key: string; item: Listed; phrase?: undefined } | { key: string; item?: undefined; phrase: Phrase }

export function useEntries({ book, ex, word }: VocabularyProps): { entries: Entry[]; particles: Listed[] } {
  const { s } = ex
  useWordTables((x) => x[book.lang.code])
  return useMemo(() => {
    const { main, particles } = listed(s, word)
    const entries = main.flatMap((item, i): Entry[] => {
      // 拆开看意思就不对的几个词，合起来写一格，放在它的几个词前面
      const phrase = phraseOf(s, item.word)
      const before = main[i - 1]
      const first = phrase && (!before || phraseOf(s, before.word) !== phrase)
      return [...(first ? [{ key: `phrase-${phrase.at[0]}`, phrase }] : []), { key: `word-${item.word.at[0]}`, item }]
    })
    return { entries, particles }
  }, [s, word])
}

/** 一个按钮至少这么大 */
export const TARGET = 44
/** 右上角一个喇叭，右下角两个按钮：图标比按得到的地方小，字可以离它们近一点 */
export const SOUND = 36
export const ACTIONS = 72
/** 一格最矮这么高，右上角和右下角的按钮才不叠在一起 */
export const CELL = TARGET * 2

/** 一格的骨架：整格是一个按钮，用来选中；喇叭、收藏、查询浮在它上面，各点各的。两种排法在后面接着写自己的 */
export const cell: CSSObject = {
  position: 'relative',
  display: 'grid',
  // 用键盘走到、回来时滚到它，不贴着边
  scrollMarginBlock: 12,
  ...wordColors(),
  '& > .pick': { width: '100%', borderRadius: 'inherit', '&.Mui-focusVisible': { outlineOffset: -2 } },
  '& > .sound, & > .acts': { position: 'absolute', zIndex: 1, right: 0, display: 'flex' },
  '& > .sound': { top: 0 },
  '& > .acts': { bottom: 0 },
  // 按钮本身就有 44，点击范围不再往外伸，不碰到旁边那一格
  '& > .sound button::after, & > .acts button::after': { inset: 0 },
  // 平时安静：和正文的颜色离得近一点。选中、出声时用词自己的颜色
  '& > .sound button': { color: `color-mix(in srgb, var(--word, ${role('on-surface-variant')}) 74%, ${role('on-surface-variant')})` },
  '&[data-on] > .sound button, & > .sound button[data-state=sounding]': { color: `var(--word, ${role('on-surface')})` },
  '& > .acts button': { color: role('primary') },
  // 收藏过的，没选中时也看得出：和选中以后的书签在同一个地方
  '& .kept': { position: 'absolute', right: 11, bottom: 11, color: role('primary') },
  '& .reading': { fontSize: typeSize.captionSmall, lineHeight: '17px', color: role('on-surface-variant'), whiteSpace: 'nowrap' },
  '& .lemma': { fontWeight: 600, color: `var(--word, ${role('on-surface')})`, whiteSpace: 'nowrap' },
  '& .note': { fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant'), overflowWrap: 'anywhere' },
}
/** 选中的一格：淡淡一层书的颜色，左边一条 */
export const picked: CSSObject = {
  background: `color-mix(in srgb, ${role('primary')} 10%, ${role('paper')})`,
  borderRadius: radius.small,
  '&::before': { content: '""', position: 'absolute', zIndex: 1, inset: '0 auto 0 0', width: 4, borderRadius: `${radius.small}px 0 0 ${radius.small}px`, background: role('primary') },
}
/** 只在量的时候：每一样都不换行，看它自己有多宽 */
export const measuring: CSSObject = { '&[data-measure] :is(.reading,.lemma,.meaning,.line)': { width: 'max-content', maxWidth: 'none', flexWrap: 'nowrap', whiteSpace: 'nowrap', padding: 0 } }
const Hidden = styled('span')(visuallyHidden)

interface SlotProps {
  on: boolean
  draft: FavoriteDraft
  /** 能收藏的才有书签，能查的才有问号 */
  save: boolean
  lookUp?: { lemma: string; open(): void } | undefined
}
/** 选中以后右下角的两个按钮：查询、收藏。位置一直留着，出现时别的东西不动 */
function Acts({ on, draft, save, lookUp }: SlotProps) {
  const { t } = useTranslation(['reader', 'explain'])
  if (!on) return null
  return (
    <span className="acts">
      {lookUp && (
        <IconButton
          testId={ids.reader.wordLink}
          data-id={lookUp.lemma}
          icon="ask"
          size="medium"
          label={t('explain:lookUp')}
          onClick={(e) => {
            // Safari 里点按钮不会得到焦点。先放上去，关掉查询以后才回得到这里
            e.currentTarget.focus({ preventScroll: true })
            lookUp.open()
          }}
        />
      )}
      {save && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
    </span>
  )
}
/** 没选中、但是收藏过的 */
function Kept({ on, draft }: Pick<SlotProps, 'on' | 'draft'>) {
  const { t } = useTranslation()
  const saved = useIsSaved(draft.id)
  if (on || !saved) return null
  return (
    <>
      <Hidden>{t('action.saved')}</Hidden>
      <Icon className="kept" name="bookmark" size={22} filled />
    </>
  )
}

/** 一格里要写的几样。怎么摆由两种排法各自决定 */
export interface CellParts {
  /** 放在最外面那一层上的 */
  root: Record<string, unknown>
  /** 选中的按钮上的 */
  pick: { 'aria-pressed': boolean; onClick(): void }
  reading: ReactNode
  lemma: ReactNode
  tags: ReactNode
  /** 书里写成的别的样子和它的变形 */
  forms: ReactNode
  /** 词典读音、用法这些不常有的 */
  notes: string[]
  meaning: ReactNode
  kept: ReactNode
  sound: ReactNode
  acts: ReactNode
}
interface CellProps {
  book: Book
  ex: Explaining
  shape: Shape
  render(parts: CellParts): ReactNode
}
const SPEAKER = 20

export function WordCell({ book, ex, item, shape, testId = ids.reader.wordItem, render }: CellProps & { item: Listed; testId?: string }) {
  const { t } = useTranslation('reader')
  const { word, text, on, spots } = item
  const { lang } = book
  const { s } = ex
  const native = book.record.explainLang
  const { draft, meaning } = useWord(book, s, word)
  const open = useOpenWord(book, s, word)
  const { lemma, lemmaReading, pos, type, dictionaryReading, note } = word
  const facts = useWordFacts(lang.code, { lemma, reading: lemmaReading, pos, type })
  // 音标只有书里那个写法的。写法和原形一样时，也就是原形的；不一样时查词表
  const known = lemmaReading ?? (!lang.readingAbove && !spots.length ? word.reading : undefined) ?? facts.reading ?? ''
  const small = isFunctionWord(word)
  const save = canSave(word)
  const tagged = { lemma, reading: lemmaReading, pos, type }
  return render({
    root: { 'data-testid': testId, 'data-id': text, 'data-at': word.at[0], 'data-class': small ? undefined : wordClass(word), 'data-shape': shape, 'data-on': on || undefined },
    pick: { 'aria-pressed': on, onClick: () => reader.pick(on ? null : s.words.findIndex((w) => w.at[0] === word.at[0])) },
    reading: known !== lemma && known && (
      <BookText className="reading" lang={lang} data-reading="">
        {known}
      </BookText>
    ),
    lemma: (
      <BookText as="b" className="lemma" lang={lang}>
        {small ? text : lemma}
      </BookText>
    ),
    tags: <WordTags lang={lang.code} native={native} word={tagged} />,
    forms: small ? null : spots.map((spot) => <WordForm key={spot.word.at[0]} spot={spot} lang={lang} native={native} />),
    notes: [...(dictionaryReading ? [t('dictionaryReading', { reading: dictionaryReading })] : []), ...(note ? [note] : [])],
    meaning: small ? meaning || <ParticleName book={book} word={word} /> : <WordMeaning ex={ex} book={book} word={word} meaning={meaning} />,
    kept: save && <Kept on={on} draft={draft} />,
    sound: (
      <span className="sound">
        <SpeakWord testId={ids.reader.speakWord} lang={lang.code} word={tagged} unusual={!!dictionaryReading} iconSize={SPEAKER} />
      </span>
    ),
    acts: <Acts on={on} draft={draft} save={save} lookUp={{ lemma, open }} />,
  })
}
export function PhraseCell({ book, ex, phrase, on, shape, render }: CellProps & { phrase: Phrase; on: boolean }) {
  const { lang } = book
  const terms = termsOf(lang.code, book.record.explainLang)
  const tagged = { pos: 'X', type: 'phrase' }
  const draft = phraseDraft(placeOf(book, ex.s), phrase)
  return render({
    root: { 'data-testid': ids.explain.phrase, 'data-id': draft.text, 'data-shape': shape, 'data-on': on || undefined },
    pick: { 'aria-pressed': on, onClick: () => (on ? reader.pick(null) : reader.pick(null, phrase.at[0])) },
    reading: null,
    lemma: (
      <BookText as="b" className="lemma" lang={lang}>
        {draft.text}
      </BookText>
    ),
    tags: <ShortTerm testId={ids.word.tags} lang={terms.lang} parts={[{ id: 'word', text: terms.short(tagged) }]} spoken={terms.word(tagged)} />,
    forms: null,
    notes: [],
    meaning: phrase.meaning,
    kept: <Kept on={on} draft={draft} />,
    sound: (
      <span className="sound">
        <SpeakWord testId={ids.reader.speakWord} lang={lang.code} word={{ lemma: draft.text, ...tagged }} iconSize={SPEAKER} />
      </span>
    ),
    acts: <Acts on={on} draft={draft} save />,
  })
}
export const widthOf = (e: Element | null): number => (e ? Math.ceil(e.getBoundingClientRect().width) : 0)
const wordWidths = (c: Element): Natural => {
  const [reading = 0, lemma = 0, meaning = 0, line = 0] = ['.reading', '.lemma', '.meaning', '.line'].map((x) => widthOf(c.querySelector(x)))
  return { reading, lemma, meaning, line }
}
/** 每一格怎么排。按现在的字体和宽度量，窗口、字号、字体、内容变了就再量 */
export function useShapes(deps: unknown, room: Pick<Room, 'gap' | 'pad' | 'apart' | 'above'> & { actions?: number }, widths: (cell: Element) => Natural = wordWidths): { grid: RefObject<HTMLUListElement | null>; shapes: Shape[] } {
  const grid = useRef<HTMLUListElement>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const fonts = useFontsVersion()
  const { gap, pad, apart, above, actions = ACTIONS } = room
  // biome-ignore lint/correctness/useExhaustiveDependencies: 词变了、字体到了，都要重新量
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      const width = el.clientWidth
      if (!width) return
      el.dataset.measure = ''
      const list = [...el.children].map(widths)
      delete el.dataset.measure
      const next = arrange(list, { width, gap, pad, apart, above, actions, sound: SOUND, em: Number.parseFloat(getComputedStyle(el).fontSize) })
      el.style.setProperty('--head', `${next.head}px`)
      setShapes((old) => (old.length === next.shapes.length && old.every((x, i) => x === next.shapes[i]) ? old : next.shapes))
    }
    measure()
    // 宽度变了、重音查到了、意思填上了，都会改变格子的大小。
    // 重排又会改格子的大小，所以等到下一帧再量，不在通知里面改
    let frame = 0
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    watch.observe(el)
    for (const c of el.querySelectorAll('.meaning, .line')) watch.observe(c)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
    }
  }, [deps, gap, pad, apart, above, actions, widths, fonts])
  return { grid, shapes }
}
/** 助词这一格要给按钮留的地方：喇叭和两个按钮排成一行 */
export const SMALL = SOUND + TARGET * 2
