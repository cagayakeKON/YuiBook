import { styled } from '@mui/material/styles'
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteDisplay, type FavoriteView, faceOf, favoriteMatch, favoriteQuoteKey } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, type Point } from '../../ui/index.ts'
import { MiniCover } from './covers.tsx'
import { RULE } from './look.ts'
import { step } from './move.ts'
import { Row } from './Row.tsx'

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
  '& > ul[data-columns="2"]': { position: 'relative', '&::after': { content: '""', position: 'absolute', left: '50%', insetBlock: '10px', width: 1, background: RULE } },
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
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const at = list.findIndex((v) => v.id === target.dataset.key)
    const go = (n: number) => e.currentTarget.querySelectorAll<HTMLElement>('[data-key]')[n]?.focus()
    const next = step(e.key, at, columns, list.length)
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

  // 仅合并相邻的同一来源，绝不改变排序。跨组时键盘导航仍以列表为准。
  const groups: { start: number; items: FavoriteView[]; source: string }[] = []
  for (const [i, v] of list.entries()) {
    const from = v.record.source
    const source = phone && from.from === 'book' ? from.bookId : ''
    const last = groups.at(-1)
    if (last && last.source === source) last.items.push(v)
    else groups.push({ start: i, source, items: [v] })
  }
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }} onKeyDown={onKeyDown} aria-label={t('title')}>
      {hint && <Hint data-testid={ids.favorites.hint}>{t(`hint.${hint}`)}</Hint>}
      {groups.map(({ items, start }) => {
        const first = items[0]
        if (!first) return null
        const grid = (
          <Rows key={first.id} data-dense={display.compact || undefined} data-columns={columns} style={{ '--columns': columns } as CSSProperties}>
            {items.map((v, i) => (
              <Row
                key={v.id}
                phone={phone}
                display={display}
                v={v}
                lazy={start + i >= 12 && start + i < list.length - EAGER_TAIL}
                mixed={mixed}
                quote={display[favoriteQuoteKey(columns)]}
                source={!phone && columns === 1}
                current={picked === null && current === v.id}
                picked={picked ? picked.has(v.id) : null}
                onOpen={onOpen}
                onMenu={onMenu}
              />
            ))}
          </Rows>
        )
        if (!phone) return grid
        return (
          <Section key={first.id}>
            {first.bookTitle && (
              <h2>
                {first.book && <MiniCover face={faceOf(first.book)} />}
                <BookText lang={first.book?.lang ?? first.lang}>{first.bookTitle}</BookText>
              </h2>
            )}
            {grid}
          </Section>
        )
      })}
    </fieldset>
  )
}
