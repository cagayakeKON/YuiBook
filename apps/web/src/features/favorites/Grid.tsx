import { styled } from '@mui/material/styles'
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteView, favoriteMatch } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import type { Point } from '../../ui/index.ts'
import { RULE } from './look.ts'
import { step } from './move.ts'
import { Row } from './Row.tsx'

/**
 * 从头到尾一张连续的网格，照存的先后（或者书里的先后）一条接一条，不按书、日期、句子分开。
 * 二十个词来自二十个句子，两栏也是整整十行。
 */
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
  list: FavoriteView[]
  columns: FavoriteColumns
  query: string
  mixed: boolean
  origin: boolean
  current: string | null
  picked: ReadonlySet<string> | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
  onRemove(v: FavoriteView): void
}
export function Grid({ list, columns, query, mixed, origin, current, picked, onOpen, onMenu, onRemove }: GridProps) {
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
  return (
    <>
      {hint && <Hint data-testid={ids.favorites.hint}>{t(`hint.${hint}`)}</Hint>}
      <Rows data-columns={columns} style={{ '--columns': columns } as CSSProperties} onKeyDown={onKeyDown}>
        {list.map((v, i) => (
          <Row key={v.id} v={v} lazy={i >= 12 && i < list.length - EAGER_TAIL} mixed={mixed} origin={origin} current={picked === null && current === v.id} picked={picked ? picked.has(v.id) : null} onOpen={onOpen} onMenu={onMenu} />
        ))}
      </Rows>
    </>
  )
}
