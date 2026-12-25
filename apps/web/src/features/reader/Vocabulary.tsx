import { styled } from '@mui/material/styles'
import { isFunctionWord, wordClass } from '@yuibook/shared'
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, phraseDraft, phraseOf, type Sentence } from '../../data/index.ts'
import { useWordTables } from '../../engine/text/facts.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize, wordColors } from '../../theme/index.ts'
import { BookText, Icon, IconButton, Pressable, ShortTerm } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { WordMore } from '../lookup/index.ts'
import { SaveButton } from '../saving/index.ts'
import { SpeakWord, useWordFacts, WordSpot, WordTags } from '../word/index.ts'
import { type Listed, listed } from './listed.ts'
import { canSave, LookUpWord, ParticleName, placeOf, useOpenWord, useWord, WordMeaning } from './parts.tsx'
import { reader } from './store.ts'
import { pairUp } from './study.ts'
import { useFontsVersion } from './useViewport.ts'

/** 左右两栏之间的空。一行里能写意思的地方少于这么宽，就不并排 */
const GAP = 18
const ROOM = 2.6
/** 右边至少有这么宽时，意思才分成两行写 */
const TWO_LINES = 5

const Grid = styled('div')({
  '--rule': `color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`,
  // 选中的词和它下面展开的内容，用同一种底色
  '--picked': `color-mix(in srgb, ${role('primary')} 10%, ${role('paper')})`,
  display: 'grid',
  gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
  columnGap: GAP,
  marginInline: -10,
  // 第一行上面不画线，译文和单词中间的空已经分开了
  '& > button:first-of-type, & > [data-shape=half]:first-of-type + [data-shape=half]': { borderTopColor: 'transparent' },
  // 展开的内容自己有底色，紧接着的那一行上面不再画线
  '& > [data-word-detail] + *, & > [data-word-detail] + [data-shape=half] + [data-shape=half]': { borderTopColor: 'transparent' },
})
/** 一格：左边读音、原形、词性和重音，右边是在这一句里的意思 */
const Cell = styled(Pressable)({
  position: 'relative',
  display: 'grid',
  gridTemplateColumns: 'minmax(var(--head,4em),max-content) minmax(0,1fr)',
  gridTemplateRows: 'auto auto minmax(0,1fr)',
  columnGap: 12,
  padding: '9px 10px 10px',
  borderRadius: 0,
  borderTop: '1px solid var(--rule)',
  ...wordColors(),
  '& > .reading': { gridArea: '1/1', fontSize: typeSize.captionSmall, lineHeight: '17px', color: role('on-surface-variant'), whiteSpace: 'nowrap' },
  '& > .lemma': { gridArea: '2/1', fontSize: '1.36em', lineHeight: 1.36, fontWeight: 600, color: `var(--word, ${role('on-surface')})`, whiteSpace: 'nowrap' },
  '& > .tags': { gridArea: '3/1', justifySelf: 'start', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', marginTop: 3, minHeight: 20 },
  '& > .meaning': { gridArea: '2 / 2 / span 2 / auto', alignSelf: 'start', paddingTop: '.28em', lineHeight: 1.45, textWrap: 'pretty' },
  // 读音写在上面的语言：并排的两格从下往上对齐，没有读音的那个也不错开
  '&[data-above]': { alignContent: 'end', gridTemplateRows: 'auto auto auto' },
  '&[data-shape=row], &[data-shape=flow]': { gridColumn: '1/-1' },
  // 放不下的：意思写在下面，词性接在原形后面
  '&[data-shape=flow]': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: '0 10px',
    '& > .reading': { flex: '0 0 100%' },
    '& > .lemma': { whiteSpace: 'normal', overflowWrap: 'anywhere', textWrap: 'balance' },
    '& > .tags': { margin: 0, transform: 'translateY(-.12em)' },
    '& > .meaning': { flex: '0 0 100%', paddingTop: 3, lineHeight: 1.6, overflowWrap: 'anywhere' },
  },
  // 只在量的时候：一律先当成半行，看放不放得下
  '[data-measure] > &&': { gridColumn: 'auto', display: 'grid', '& > .reading, & > .lemma, & > .tags': { width: 'max-content', flexWrap: 'nowrap', whiteSpace: 'nowrap' }, '& > .meaning': { overflowWrap: 'normal' } },
  '& > svg': { position: 'absolute', right: 6, bottom: 8, color: role('on-surface-variant'), opacity: 0, transition: 'transform .16s, opacity .16s' },
  '@media (hover: hover)': { '&:hover > svg': { opacity: 1 } },
  '&.Mui-focusVisible': { zIndex: 1, outlineOffset: -2 },
  '&[data-on]': { background: 'var(--picked)', borderRadius: radius.small, borderTopColor: 'transparent', '& > svg': { opacity: 1 }, '&::before': { content: '""', position: 'absolute', inset: '0 auto 0 0', width: 4, borderRadius: `${radius.small}px 0 0 ${radius.small}px`, background: role('primary') } },
  '&[aria-expanded=true]': { borderRadius: `${radius.small}px ${radius.small}px 0 0`, '& > svg': { transform: 'rotate(180deg)' }, '&::before': { borderRadius: `${radius.small}px 0 0 0` } },
  // 选中的那一行下面的线不再画。并排的两格，旁边那一格的线留着
  '&[data-on]:not([data-shape=half]) + *': { borderTopColor: 'transparent' },
})
const Detail = styled('div')({
  gridColumn: '1/-1',
  padding: '8px 14px 12px',
  marginBottom: 6,
  borderRadius: radius.small,
  background: 'var(--picked)',
  ...wordColors(),
  '--mark-bg': role('paper'),
  '&[data-from=start]': { borderTopLeftRadius: 0 },
  '&[data-from=end]': { borderTopRightRadius: 0 },
  '&[data-from=row]': { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
})
const Top = styled('div')({
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  '& > div': { flex: 1, padding: '10px 0 6px', '& > small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') } },
  '& > span': { flex: 'none', display: 'flex', marginRight: -10 },
})
/** 功能词：不占格子，一起写在最后。不带颜色 */
const Rest = styled('div')({
  gridColumn: '1/-1',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '0 4px',
  padding: '4px 2px',
  borderTop: '1px solid var(--rule)',
  '& > button': {
    minHeight: 44,
    padding: '0 8px',
    borderRadius: radius.small,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    fontSize: '.92em',
    lineHeight: 1.4,
    color: role('on-surface-variant'),
    '& > b': { fontSize: '1.14em', fontWeight: 600, color: role('on-surface') },
    '& > span': { overflowWrap: 'anywhere' },
    '&[data-on]': { background: 'var(--picked)', boxShadow: `inset 0 -3px ${role('primary')}` },
  },
})

type Entry = { key: string; word: Listed; phrase?: undefined } | { key: string; word?: undefined; phrase: NonNullable<Sentence['phrases']>[number] }
interface Common {
  book: Book
  ex: Explaining
}
interface CellProps extends Common {
  shape: 'half' | 'row' | 'flow'
  open: boolean
  onOpen(): void
}

const Chevron = () => <Icon name="chevronDown" size={18} />
function WordCell({ book, ex, item, shape, open, onOpen }: CellProps & { item: Listed }) {
  const { word, text, on } = item
  const { lang } = book
  const { meaning } = useWord(book, ex.s, word)
  const { lemma, lemmaReading, pos, type } = word
  const facts = useWordFacts(lang.code, { lemma, reading: lemmaReading, pos, type })
  // 音标只有书里那个写法的。写法和原形一样时，也就是原形的；不一样时查词表
  const known = lemmaReading ?? (!lang.readingAbove && !item.spots.length ? word.reading : undefined) ?? facts.reading ?? ''
  const reading = known !== lemma && known
  return (
    <Cell data-testid={ids.reader.wordItem} data-id={text} data-at={word.at[0]} data-class={wordClass(word)} data-shape={shape} data-above={lang.readingAbove ? '' : undefined} data-on={on || open || undefined} aria-expanded={open} onClick={onOpen}>
      {reading && lang.readingAbove && (
        <BookText className="reading" lang={lang} data-reading="">
          {reading}
        </BookText>
      )}
      <BookText as="b" className="lemma" lang={lang}>
        {lemma}
      </BookText>
      <span className="tags">
        {reading && !lang.readingAbove && (
          <Phonetic lang={lang.code} data-reading="">
            {reading}
          </Phonetic>
        )}
        <WordTags lang={lang.code} native={book.record.explainLang} word={{ lemma, reading: lemmaReading, pos, type }} />
      </span>
      <span className="meaning">
        <WordMeaning ex={ex} book={book} word={word} meaning={meaning} />
      </span>
      <Chevron />
    </Cell>
  )
}
const Phonetic = styled('span')({ fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') })

/** 拆开看意思就不对的几个词，合起来写一格，放在它的几个词前面 */
function PhraseCell({ book, ex, phrase, shape, open, onOpen }: CellProps & { phrase: NonNullable<Entry['phrase']> }) {
  const terms = termsOf(book.lang.code, book.record.explainLang)
  const tagged = { pos: 'X', type: 'phrase' }
  const { text } = phraseDraft(placeOf(book, ex.s), phrase)
  return (
    <Cell data-testid={ids.explain.phrase} data-id={text} data-shape={shape} data-above={book.lang.readingAbove ? '' : undefined} data-on={open || undefined} aria-expanded={open} onClick={onOpen}>
      <BookText as="b" className="lemma" lang={book.lang}>
        {text}
      </BookText>
      <span className="tags">
        <ShortTerm testId={ids.word.tags} lang={terms.lang} parts={[{ id: 'word', text: terms.short(tagged) }]} spoken={terms.word(tagged)} />
      </span>
      <span className="meaning">{phrase.meaning}</span>
      <Chevron />
    </Cell>
  )
}

/** 点开的词接在它那一行下面：全称、书里的写法、朗读、收藏，再是别的意思和例句 */
function WordDetail({ book, ex, item, from }: Common & { item: Listed; from: string }) {
  const { t } = useTranslation(['reader', 'explain'])
  const { word, text, spots } = item
  const { s } = ex
  const { draft } = useWord(book, s, word)
  const openAll = useOpenWord(book, s, word)
  const { lemma, lemmaReading, pos, type, dictionaryReading, note } = word
  const facts = useWordFacts(book.lang.code, { lemma, reading: lemmaReading, pos, type })
  const terms = termsOf(book.lang.code, book.record.explainLang)
  const small = isFunctionWord(word)
  return (
    <Detail data-testid={ids.reader.wordDetail} data-word-detail="" data-id={text} data-class={wordClass(word)} data-from={from} role="group" aria-label={lemma}>
      <Top>
        <div>
          {!facts.broken && <small lang={terms.lang}>{terms.full({ pos, type: facts.type ?? type }, facts.accent)}</small>}
          {spots.map((spot) => (
            <WordSpot key={spot.word.at[0]} spot={spot} lang={book.lang} native={book.record.explainLang} />
          ))}
          {dictionaryReading && <small>{t('dictionaryReading', { reading: dictionaryReading })}</small>}
          {note && <small>{note}</small>}
        </div>
        <span>
          <SpeakWord testId={ids.reader.speakWord} lang={book.lang.code} word={{ lemma, reading: lemmaReading, pos, type }} unusual={!!dictionaryReading} />
          {canSave(word) && <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />}
          {(!small || word.meaning) && <IconButton testId={ids.reader.wordLink} data-id={lemma} icon="ask" size="medium" label={t('explain:lookUp')} onClick={openAll} />}
        </span>
      </Top>
      <LookUpWord book={book} s={s} word={word} />
      {!small && <WordMore word={{ type: 'word', lang: book.lang.code, lemma, reading: lemmaReading, bookId: book.id, sentenceId: s.id }} />}
    </Detail>
  )
}
function PhraseDetail({ book, ex, phrase }: Common & { phrase: NonNullable<Entry['phrase']> }) {
  const { t } = useTranslation('reader')
  const draft = phraseDraft(placeOf(book, ex.s), phrase)
  const terms = termsOf(book.lang.code, book.record.explainLang)
  return (
    <Detail data-testid={ids.reader.wordDetail} data-word-detail="" data-id={draft.text} data-from="row" role="group" aria-label={draft.text}>
      <Top>
        <div>
          <small lang={terms.lang}>{terms.word({ pos: 'X', type: 'phrase' })}</small>
        </div>
        <span>
          <SpeakWord testId={ids.reader.speakWord} lang={book.lang.code} word={{ lemma: draft.text, pos: 'X', type: 'phrase' }} />
          <SaveButton draft={draft} testId={ids.reader.save} size="medium" label={t('favoriteWord')} />
        </span>
      </Top>
    </Detail>
  )
}

/** 每一格能不能只占半行。按现在的字体和宽度量，窗口、字号、字体变了就再量 */
function useFits(entries: readonly Entry[]) {
  const grid = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState<boolean[]>([])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 词变了，格子也变了，要重新量
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      const cells = [...el.querySelectorAll<HTMLElement>(':scope > [data-shape]')]
      if (!cells.length || !el.clientWidth) return
      el.dataset.measure = ''
      el.style.removeProperty('--head')
      const inner = (cells[0]?.clientWidth ?? 0) - 20
      const em = Number.parseFloat(getComputedStyle(el).fontSize)
      const heads = cells.map((c) => Math.max(...[...c.querySelectorAll<HTMLElement>(':scope > :is(.reading,.lemma,.tags)')].map((x) => x.offsetWidth)))
      // 意思从同一个地方写起。特别长的不算，只把自己的往右推
      const head = Math.ceil(Math.max(em * 3, ...heads.filter((w) => w <= inner * 0.56)))
      el.style.setProperty('--head', `${head}px`)
      const next = cells.map((c, i) => {
        const meaning = c.querySelector<HTMLElement>(':scope > .meaning')
        const room = inner - 12 - Math.max(head, heads[i] ?? 0)
        if (!meaning || room < em * ROOM) return false
        const style = getComputedStyle(meaning)
        const lines = Math.round((meaning.offsetHeight - Number.parseFloat(style.paddingTop)) / Number.parseFloat(style.lineHeight))
        return meaning.scrollWidth <= meaning.clientWidth + 1 && lines <= (room >= em * TWO_LINES ? 2 : 1)
      })
      delete el.dataset.measure
      setFits((old) => (old.length === next.length && old.every((x, i) => x === next[i]) ? old : next))
    }
    measure()
    // 宽度变了、重音查到了、意思填上了，都会改变格子的大小
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    for (const c of el.querySelectorAll(':scope > [data-shape]')) watch.observe(c)
    return () => watch.disconnect()
  }, [entries, useFontsVersion()])
  return { grid, fits }
}

/** 一句里的每个词。短的两个一行，长的自己占一行；功能词合起来写在最后 */
export function Vocabulary({ book, ex, word }: Common & { word: number | null }) {
  const { s } = ex
  useWordTables((x) => x[book.lang.code])
  const { entries, particles } = useMemo(() => {
    const { main, particles } = listed(s, word)
    const entries: Entry[] = main.flatMap((item, i): Entry[] => {
      const phrase = phraseOf(s, item.word)
      const before = main[i - 1]
      const first = phrase && (!before || phraseOf(s, before.word) !== phrase)
      return [...(first ? [{ key: `phrase-${phrase.at[0]}`, phrase }] : []), { key: `word-${item.word.at[0]}`, word: item }]
    })
    return { entries, particles }
  }, [s, word])
  // 点开的是哪一个。又在原句里点了别的词，就收起来
  const [opened, setOpened] = useState<{ key: string; word: number | null } | null>(null)
  const open = opened && opened.word === word ? opened.key : null
  const { grid, fits } = useFits(entries)
  const toggle = (key: string, picked: number | null) => {
    if (open === key) return setOpened(null)
    setOpened({ key, word: picked })
    if (picked !== word) reader.pick(picked)
  }
  useLayoutEffect(() => {
    if (!open) return
    const detail = grid.current?.querySelector<HTMLElement>('[data-word-detail]')
    if (detail) reveal(detail)
  }, [open, grid])
  if (!entries.length && !particles.length) return null
  const cells = pairUp(entries.map((_, i) => fits[i] ?? false)).flatMap((row): ReactNode[] => {
    const inRow = row.map((i) => entries[i] as Entry)
    const hit = inRow.find((e) => e.key === open)
    return [
      ...inRow.map((e, k) => {
        const props = { book, ex, open: e.key === open, shape: row.length > 1 ? ('half' as const) : fits[row[k] as number] ? ('row' as const) : ('flow' as const) }
        return e.word ? (
          <WordCell
            key={e.key}
            {...props}
            item={e.word}
            onOpen={() =>
              toggle(
                e.key,
                s.words.findIndex((w) => w.at[0] === e.word.word.at[0]),
              )
            }
          />
        ) : (
          <PhraseCell key={e.key} {...props} phrase={e.phrase} onOpen={() => toggle(e.key, null)} />
        )
      }),
      ...(hit ? [hit.word ? <WordDetail key="detail" book={book} ex={ex} item={hit.word} from={inRow.length < 2 ? 'row' : hit === inRow[0] ? 'start' : 'end'} /> : <PhraseDetail key="detail" book={book} ex={ex} phrase={hit.phrase} />] : []),
    ]
  })
  const small = particles.find((p) => `small-${p.word.at[0]}` === open)
  return (
    <Grid ref={grid} data-vocabulary="">
      {cells}
      {particles.length > 0 && (
        <Rest key="rest">
          {particles.map((p) => {
            const key = `small-${p.word.at[0]}`
            return (
              <Pressable key={key} data-testid={ids.reader.particle} data-id={p.text} data-at={p.word.at[0]} data-on={p.on || open === key || undefined} aria-expanded={open === key} onClick={() => setOpened(open === key ? null : { key, word })}>
                <BookText as="b" lang={book.lang}>
                  {p.text}
                </BookText>
                <span>{p.word.meaning || <ParticleName book={book} word={p.word} />}</span>
              </Pressable>
            )
          })}
        </Rest>
      )}
      {small && <WordDetail key="detail" book={book} ex={ex} item={small} from="none" />}
    </Grid>
  )
}

/** 展开的内容要看得见：一屏放得下就整个露出来，放不下就把那一行放到最上面 */
export function reveal(el: HTMLElement) {
  const box = el.closest<HTMLElement>('[data-study]')
  if (!box) return
  const row = (el.previousElementSibling as HTMLElement | null) ?? el
  const [area, top, bottom] = [box.getBoundingClientRect(), row.getBoundingClientRect().top - 8, el.getBoundingClientRect().bottom + 12]
  if (bottom > area.bottom) box.scrollTop += Math.min(bottom - area.bottom, top - area.top)
  else if (top < area.top) box.scrollTop += top - area.top
}
