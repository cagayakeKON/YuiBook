import { styled } from '@mui/material/styles'
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteDisplay, type FavoriteView, faceOf, favoriteMatch, favoriteQuoteKey } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, type Point } from '../../ui/index.ts'
import { MiniCover } from './covers.tsx'
import { buildDualBlocks, dualVisualRows, segmentBySource, stepInRows } from './gridRows.ts'
import { RULE } from './look.ts'
import { step } from './move.ts'
import { Row } from './Row.tsx'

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
  background: role('paper'),
  borderRadius: corner.inner,
  padding: '0 15px 3px',
  marginBottom: 10,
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
const Hint = styled('p')({ margin: 0, padding: '9px 3px 5px', fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant'), borderBottom: `1px solid ${RULE}` })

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
export function Grid({ phone, display, list, columns, query, mixed, current, picked, onOpen, onMenu, onRemove }: GridProps) {
  const { t } = useTranslation('favorites')
  // 只在原句、笔记里才找得到的，一条里看不出为什么找到它，说一声
  const found = query.trim() ? new Set(list.map((v) => favoriteMatch(v, query))) : null
  const hint = found?.has('sentence') ? 'sentence' : found?.has('note') || found?.has('tag') ? 'note' : null
  const dual = phone && columns === 2
  const dualBlocks = dual ? buildDualBlocks(list) : null
  const visualRows = dualBlocks ? dualVisualRows(dualBlocks) : null
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const at = list.findIndex((v) => v.id === target.dataset.key)
    const go = (n: number) => e.currentTarget.querySelectorAll<HTMLElement>('[data-key]')[n]?.focus()
    const next = visualRows ? stepInRows(e.key, at, visualRows) : step(e.key, at, columns, list.length)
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
      lazy={index >= 12 && index < list.length - EAGER_TAIL}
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

  if (dual && dualBlocks) {
    return (
      <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }} onKeyDown={onKeyDown} aria-label={t('title')}>
        {hint && <Hint data-testid={ids.favorites.hint}>{t(`hint.${hint}`)}</Hint>}
        {dualBlocks.map((block) => {
          if (block.type === 'pair-single') {
            const left = block.left.items[0]
            const right = block.right.items[0]
            if (!left || !right) return null
            return (
              <PairRow key={`${left.id}:${right.id}`} data-dual-pair="">
                <Section data-paired="">
                  {renderHead(left)}
                  <Rows data-dense={display.compact || undefined} data-columns="2" data-single-card="" style={{ '--columns': 1 } as CSSProperties}>
                    {renderRow(left, block.left.start)}
                  </Rows>
                </Section>
                <Section data-paired="">
                  {renderHead(right)}
                  <Rows data-dense={display.compact || undefined} data-columns="2" data-single-card="" style={{ '--columns': 1 } as CSSProperties}>
                    {renderRow(right, block.right.start)}
                  </Rows>
                </Section>
              </PairRow>
            )
          }
          if (block.type === 'full-single') {
            const only = block.segment.items[0]
            if (!only) return null
            return (
              <Section key={only.id} data-full-span="">
                {renderHead(only)}
                <Rows data-dense={display.compact || undefined} data-columns="1" style={{ '--columns': 1 } as CSSProperties}>
                  {renderRow(only, block.segment.start)}
                </Rows>
              </Section>
            )
          }
          const first = block.segment.items[0]
          if (!first) return null
          return (
            <Section key={first.id}>
              {renderHead(first)}
              <Rows data-dense={display.compact || undefined} data-columns="2" style={{ '--columns': 2 } as CSSProperties}>
                {block.pairs.map((v, i) => renderRow(v, block.segment.start + i))}
              </Rows>
              {block.tail && (
                <Rows data-dense={display.compact || undefined} data-columns="1" data-tail="" style={{ '--columns': 1 } as CSSProperties}>
                  {renderRow(block.tail, block.segment.start + block.pairs.length)}
                </Rows>
              )}
            </Section>
          )
        })}
      </fieldset>
    )
  }

  // 单列与宽屏：仅合并相邻同来源（手机端分卡片），绝不改变排序。
  const groups = phone ? segmentBySource(list) : [{ start: 0, source: '', items: list }]
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }} onKeyDown={onKeyDown} aria-label={t('title')}>
      {hint && <Hint data-testid={ids.favorites.hint}>{t(`hint.${hint}`)}</Hint>}
      {groups.map(({ items, start }) => {
        const first = items[0]
        if (!first) return null
        const grid = (
          <Rows key={first.id} data-dense={display.compact || undefined} data-columns={columns} style={{ '--columns': columns } as CSSProperties}>
            {items.map((v, i) => renderRow(v, start + i))}
          </Rows>
        )
        if (!phone) return grid
        return (
          <Section key={first.id}>
            {renderHead(first)}
            {grid}
          </Section>
        )
      })}
    </fieldset>
  )
}
