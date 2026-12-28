import { styled } from '@mui/material/styles'
import { type CSSProperties, type KeyboardEvent, type MouseEvent, memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteDisplay, type FavoriteView, faceOf, favoriteMatch, favoriteQuoteKey } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { BookText, type Point } from '../../ui/index.ts'
import { MiniCover } from './covers.tsx'
import { buildDualBlocks, dualVisualRows, sourceKeyOf, stepInRows } from './gridRows.ts'
import { RULE } from './look.ts'
import { step } from './move.ts'
import { focusOf, reveal } from './place.ts'
import { Row } from './Row.tsx'
import { Windowed } from './Windowed.tsx'

const PairRow = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 10,
  alignItems: 'stretch',
  marginBottom: 10,
  '& > section': {
    marginBottom: 0,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    padding: '0 12px 3px',
  },
  '& > section > ul': {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    '& > li': { flex: 1, display: 'flex', '& > *': { flex: 1 } },
  },
})

const Section = styled('section')({
  padding: '0 15px',
  '&[data-last]': { paddingBottom: 3, marginBottom: 10 },
  '&[data-continued] > ul': { '--rule': RULE },
  '&[data-continued] > ul[data-tail]': { '--rule': 'transparent' },
  '& > h2': {
    margin: 0,
    paddingTop: 6,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minHeight: 39,
    color: role('on-surface-variant'),
    fontSize: typeSize.caption,
    fontWeight: 600,
    '& > span': { maxWidth: '80%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    '&::after': { content: '""', flex: 1, height: 1, background: RULE },
  },
  '& > ul[data-columns="2"]:not([data-single-card])': { position: 'relative', '&::after': { content: '""', position: 'absolute', left: '50%', insetBlock: '10px', width: 1, background: RULE } },
  '& > ul[data-tail]': { borderTop: `1px solid ${RULE}` },
})
const Rows = styled('ul')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(var(--columns),minmax(0,1fr))',
  columnGap: 32,
  alignItems: 'stretch',
  // 第一行上面没有线
  ...Object.fromEntries([1, 2, 3].map((n) => [`&[data-columns="${n}"] > li:nth-of-type(n+${n + 1})`, { '--rule': RULE }])),
  [theme.breakpoints.down('sm')]: { columnGap: 20, '--tall': '69px', '&[data-columns="2"]': { '--tall': '117px' } },
  '@media (max-width:375px)': { columnGap: 18 },
}))
const Hint = styled('p')(({ theme }) => ({ margin: 0, padding: '9px 3px 5px', fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant'), borderBottom: `1px solid ${RULE}`, [theme.breakpoints.down('sm')]: { margin: '0 var(--inset)', paddingInline: 0 } }))

// 列表末尾提前排好约两屏。直接滚到最下面时，避免 WebKit 补画以后又把看着的推到屏幕外。
const EAGER_TAIL = 24

interface GridProps {
  phone: boolean
  display: FavoriteDisplay
  list: FavoriteView[]
  columns: FavoriteColumns
  query: string
  mixed: boolean
  current: string | null
  picked: ReadonlySet<string> | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
  onRemove(v: FavoriteView): void
}
export const Grid = memo(function Grid({ phone, display, list, columns, query, mixed, current, picked, onOpen, onMenu, onRemove }: GridProps) {
  const { t } = useTranslation('favorites')
  // 只在原句、笔记里才找得到的，一条里看不出为什么找到它，说一声
  const found = useMemo(() => (query.trim() ? new Set(list.map((v) => favoriteMatch(v, query))) : null), [list, query])
  const hint = found?.has('sentence') ? 'sentence' : found?.has('note') || found?.has('tag') ? 'note' : null
  const dual = phone && columns === 2
  const windowed = list.length > 48
  const visualRows = useMemo(() => {
    if (phone) return dual ? dualVisualRows(buildDualBlocks(list)) : list.map((_, i) => [i])
    if (!windowed) return null
    // 宽屏按实际列数分行，末行保留空列。键盘步进、锚点和测量都使用同一个索引。
    return Array.from({ length: Math.ceil(list.length / columns) }, (_, row) => {
      const first = row * columns
      return Array.from({ length: Math.min(columns, list.length - first) }, (_, i) => first + i)
    })
  }, [phone, dual, list, windowed, columns])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const at = list.findIndex((v) => v.id === target.dataset.key)
    const go = (n: number) => {
      const scroller = e.currentTarget.closest<HTMLElement>('[data-scroller]')
      const id = list[n]?.id
      if (!id || !scroller) return
      const el = focusOf(id, scroller)
      if (el) el.focus()
      else {
        reveal(scroller, id)
        requestAnimationFrame(() => focusOf(id, scroller)?.focus())
      }
    }
    const next = dual && visualRows ? stepInRows(e.key, at, visualRows) : step(e.key, at, columns, list.length)
    if (next !== null) {
      e.preventDefault()
      go(next)
    } else if (e.key === 'Delete' && picked === null) {
      const v = list[at]
      if (!v) return
      e.preventDefault()
      onRemove(v)
      go(at + 1 < list.length ? at + 1 : at - 1)
    }
  }

  const renderRow = (v: FavoriteView, index: number) => (
    <Row
      key={v.id}
      phone={phone}
      display={display}
      v={v}
      lazy={!windowed && !phone && index >= 12 && index < list.length - EAGER_TAIL}
      mixed={mixed}
      quote={display[favoriteQuoteKey(columns)]}
      source={!phone && columns === 1}
      current={picked === null && current === v.id}
      picked={picked ? picked.has(v.id) : null}
      onOpen={onOpen}
      onMenu={onMenu}
    />
  )

  const renderHead = (first: FavoriteView) =>
    first.bookTitle ? (
      <h2>
        {first.book && <MiniCover face={faceOf(first.book)} />}
        <BookText lang={first.book?.lang ?? first.lang}>{first.bookTitle}</BookText>
      </h2>
    ) : null

  const renderLine = (indices: number[]) => {
    const index = indices[0] ?? -1
    const first = list[index]
    if (!first) return null
    if (!phone)
      return (
        <Rows key={first.id} data-dense={display.compact || undefined} data-columns={columns} style={{ '--columns': columns, ...(index > 0 && { '--rule': RULE }) } as CSSProperties}>
          {indices.map((n) => list[n] && renderRow(list[n], n))}
        </Rows>
      )
    const next = list[index + 1]
    const pair = indices.length === 2 && next && sourceKeyOf(first) !== sourceKeyOf(next)
    if (pair && next) {
      return (
        <PairRow key={first.id} data-dual-pair="">
          {[first, next].map((v, i) => (
            <Section key={v.id} data-paired="">
              {renderHead(v)}
              <Rows data-dense={display.compact || undefined} data-columns="2" data-single-card="" style={{ '--columns': 1 } as CSSProperties}>
                {renderRow(v, index + i)}
              </Rows>
            </Section>
          ))}
        </PairRow>
      )
    }
    const before = list[index - 1]
    const after = list[index + indices.length]
    const start = !before || sourceKeyOf(first) !== sourceKeyOf(before)
    const last = !after || sourceKeyOf(first) !== sourceKeyOf(after)
    return (
      <Section key={first.id} data-continued={start ? undefined : ''} data-last={last ? '' : undefined} data-full-span={dual && start && indices.length === 1 ? '' : undefined}>
        {start && renderHead(first)}
        <Rows data-dense={display.compact || undefined} data-columns={indices.length} data-tail={dual && !start && indices.length === 1 ? '' : undefined} style={{ '--columns': indices.length } as CSSProperties}>
          {indices.map((n) => list[n] && renderRow(list[n], n))}
        </Rows>
      </Section>
    )
  }
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }} onKeyDown={onKeyDown} aria-label={t('title')}>
      {hint && <Hint data-testid={ids.favorites.hint}>{t(`hint.${hint}`)}</Hint>}
      {!visualRows ? (
        <Rows data-dense={display.compact || undefined} data-columns={columns} style={{ '--columns': columns } as CSSProperties}>
          {list.map(renderRow)}
        </Rows>
      ) : windowed ? (
        <Windowed list={list} rows={visualRows} estimate={dual ? (display.compact ? 104 : 124) : display.compact ? 70 : 92}>
          {renderLine}
        </Windowed>
      ) : (
        visualRows.map(renderLine)
      )}
    </fieldset>
  )
})
