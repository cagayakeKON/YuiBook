import { styled } from '@mui/material/styles'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'
import { cell, PICKED, RULE, size } from './look.ts'
import { pairUp } from './study.ts'
import { useFontsVersion } from './useViewport.ts'
import { type CellParts, Cells, type Entry, type VocabularyProps } from './words.tsx'

/**
 * 上下分开时的词表：手指点，地方窄。读音和书里的写法是一行小字，原形和意思在同一行，标签在最下面。
 * 音标占的地方多，这样的语言书里的写法写在意思下面。
 * 短的两个一行；写不下的占满一行，剩下单独一个的也占满。
 */
const Grid = styled('ul')({ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', columnGap: 8 })
const Cell = styled('li')(cell, {
  minHeight: 88,
  borderRadius: corner.chip,
  '&:not([data-on])::before': { content: '""', position: 'absolute', inset: 'auto 7px 0', height: 1, background: RULE },
  '&[data-shape=full]': { gridColumn: '1/-1' },
  // 先按半行量，放不下才占满
  '[data-measure] > &': { gridColumn: 'auto', alignSelf: 'start' },
  '&[data-on]': { background: PICKED, boxShadow: `inset 3px 0 ${role('primary')}` },
  '& > .pick': { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 1, minHeight: 88, padding: '9px 8px 9px 9px' },
  '& > .sound': { top: 0, right: 0 },
  '& > .acts': { bottom: 0, right: 0 },
  '& .kept': { right: 13, bottom: 13 },
  '& .small': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', alignContent: 'flex-start', gap: '0 6px', minHeight: '1.35em', overflowWrap: 'anywhere', paddingRight: 36 },
  '& .reading, &[data-below] .reading': { fontSize: size(11.5), lineHeight: 1.45 },
  '& .small .form': { fontSize: size(11), lineHeight: 1.5 },
  '& .pair': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 8px', overflowWrap: 'anywhere', paddingRight: 24 },
  '& .lemma, &[data-below] .lemma': { fontSize: size(19), lineHeight: 1.32 },
  '&[data-below] .lemma': { fontSize: size(18) },
  '& .meaning': { minWidth: 0, width: '100%', overflowWrap: 'anywhere', lineHeight: 1.46 },
  '& .notes': { display: 'grid', paddingBottom: 3 },
  '& .foot': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', minHeight: 20, paddingRight: 76 },
  '& .foot [data-tinted]': { fontSize: size(11), padding: '0 4px', '& > span + span[aria-hidden]:not(:first-of-type)': { marginLeft: 4, paddingLeft: 4 } },
})
const draw = (shapes: readonly Shape[], above: boolean) => (p: CellParts, i: number) => (
  <Cell {...p.root} data-shape={shapes[i] ?? 'half'}>
    <Pressable className="pick" data-testid={ids.reader.wordPick} {...p.pick}>
      <span className="small">
        {p.reading}
        {above && p.forms}
      </span>
      <span className="pair">
        {p.lemma}
        <span className="meaning">{p.meaning}</span>
      </span>
      {(p.notes || (!above && p.forms)) && (
        <span className="notes">
          {!above && p.forms}
          {p.notes}
        </span>
      )}
      <span className="foot">{p.tags}</span>
      {p.kept}
    </Pressable>
    {p.sound}
    {p.acts}
  </Cell>
)

type Shape = 'half' | 'full'
const linesIn = (el: Element | null, line: number) => (el ? Math.round(el.getBoundingClientRect().height / line) : 0)
/** 半行放不放得下：小字、原形和意思、用法各不超过两行，标签不碰到右下角的两个按钮 */
function fitsHalf(li: Element): boolean {
  const [small, pair, notes, foot] = ['.small', '.pair', '.notes', '.foot'].map((x) => li.querySelector<HTMLElement>(x))
  const unit = Number.parseFloat(getComputedStyle(li).fontSize) / 14
  return linesIn(small ?? null, 17 * unit) <= 2 && linesIn(pair ?? null, 25 * unit) <= 2 && linesIn(notes ?? null, 17 * unit) <= 2 && linesIn(foot ?? null, 20 * unit) <= 1 && (foot?.scrollWidth ?? 0) <= (foot?.clientWidth ?? 0)
}
/** 每一格占半行还是一行。按现在的字体和宽度量，窗口、字号、字体、内容变了就再量 */
function useShapes(entries: Entry[]): { grid: RefObject<HTMLUListElement | null>; shapes: Shape[] } {
  const grid = useRef<HTMLUListElement>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const fonts = useFontsVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: 词变了、字体到了，都要重新量
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      if (!el.clientWidth) return
      el.dataset.measure = ''
      const fits = [...el.children].map(fitsHalf)
      delete el.dataset.measure
      const next = pairUp(fits).flatMap((row): Shape[] => (row.length > 1 ? ['half', 'half'] : ['full']))
      setShapes((old) => (old.length === next.length && old.every((x, i) => x === next[i]) ? old : next))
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
    for (const c of el.querySelectorAll('.pair, .notes, .foot')) watch.observe(c)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
    }
  }, [entries, fonts])
  return { grid, shapes }
}

export function SplitVocabulary({ book, ex, phrase, entries }: Omit<VocabularyProps, 'word'> & { entries: Entry[] }) {
  const { grid, shapes } = useShapes(entries)
  return (
    <Grid ref={grid}>
      <Cells book={book} ex={ex} phrase={phrase} entries={entries} render={draw(shapes, book.lang.readingAbove)} />
    </Grid>
  )
}
