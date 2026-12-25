import { styled } from '@mui/material/styles'
import type { KeyboardEvent, MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, faceOf, useSettings } from '../../data/index.ts'
import { corner, lineClamp, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, faceStyle, Icon, type Point, Seal } from '../../ui/index.ts'
import { Entry } from './Entry.tsx'
import type { Sheet, SheetSection } from './sheets.ts'

/** 一本书一张白纸，纸上一条一条，中间只有细线 */
const Paper = styled('section')(({ theme }) => ({
  '& + &': { marginTop: 36 },
  // 字离边上多远。手机上排两栏、窄窗口里排三栏时，留给字的地方要多一点
  '--x': '20px',
  [theme.containerQueries('page').down(800)]: { '&:has([data-columns="3"])': { '--x': '14px' } },
  [theme.containerQueries('page').down(480)]: { '&:has([data-columns="2"])': { '--x': '12px' } },
  '& > div': { borderRadius: radius.inner, overflow: 'hidden', background: role('paper') },
  '& h3': { margin: 0, padding: '16px var(--x) 2px', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 600, color: role('on-surface-variant'), '& > small': { marginLeft: 8, font: 'inherit', fontWeight: 400, fontVariantNumeric: 'tabular-nums' } },
  '& ul + h3': { borderTop: `1px solid ${role('outline-variant')}` },
}))
const Title = styled('h2')(({ theme }) => ({
  ...theme.typography.h3,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  margin: '0 4px 10px',
  minHeight: 36,
  '& > .name': lineClamp(2),
  '& > small': { flex: 'none', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& > svg': { flex: 'none', width: 36, height: 36, padding: 7, borderRadius: corner.panel, background: role('surface-container-high'), color: role('on-surface-variant') },
}))
/**
 * 排几栏自己选，没选过时，够左右对着排才多一栏。
 * 旁边开着详情、窗口窄了，放不下选的那么多就少排，变宽了自己回来：由 CSS 算，选的数目不改。
 */
const Rows = styled('ul')({
  display: 'grid',
  overflow: 'hidden',
  gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(620px,33.3%)),1fr))',
  '&[data-columns="1"]': { gridTemplateColumns: 'minmax(0,1fr)' },
  '&[data-columns="2"]': { gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(160px,49.9%)),1fr))' },
  '&[data-columns="3"]': { gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(200px,33.3%)),1fr))' },
  // 句子和语法比较长，一栏至少这么宽才读得顺
  '&[data-long][data-columns="2"]': { gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(220px,49.9%)),1fr))' },
  '&[data-long][data-columns="3"]': { gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(220px,33.3%)),1fr))' },
})

// 列表末尾提前排好约两屏。直接滚到最下面时，避免 WebKit 补画以后又把看着的推到屏幕外。
const EAGER_TAIL = 24

/** 上一行、下一行。排成几栏时留在同一栏里，没有就到隔壁的那一条 */
function rowNear(rows: HTMLElement[], at: number, step: 1 | -1): HTMLElement | undefined {
  const cell = (el: HTMLElement | undefined) => el?.closest('li')?.getBoundingClientRect()
  const here = cell(rows[at])
  for (let i = at + step; here && rows[i]; i += step) {
    const box = cell(rows[i])
    if (box && Math.abs(box.left - here.left) < 8) return rows[i]
  }
  return rows[at + step]
}

function SheetTitle({ first, count, samples }: Sheet) {
  const { t } = useTranslation('favorites')
  const { book, record } = first
  const own = record.source.from === 'own'
  return (
    <Title>
      {book ? <Seal face={faceOf(book)} size={32} /> : <Icon name={first.bookTitle ? 'library' : record.by ? 'spark' : own ? 'edit' : 'ask'} />}
      {first.bookTitle ? (
        <BookText className="name" lang={book?.lang ?? first.lang}>
          {first.bookTitle}
        </BookText>
      ) : (
        <span className="name">{record.by ? t('fromApp', { by: record.by }) : own ? t('fromOwn') : t('fromLookup')}</span>
      )}
      <small>{samples === count ? t('samples', { count }) : count}</small>
    </Title>
  )
}

interface FavoriteListProps {
  sheets: Sheet[]
  total: number
  current: string | null
  picked: ReadonlySet<string> | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
  onRemove(v: FavoriteView): void
}
export function FavoriteList({ sheets, total, current, picked, onOpen, onMenu, onRemove }: FavoriteListProps) {
  const { t } = useTranslation('common')
  const columns = useSettings((s) => s.favoriteColumns)
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-key]')]
    const at = rows.indexOf(target)
    if (e.key.startsWith('Arrow')) {
      const next = e.key === 'ArrowDown' ? rowNear(rows, at, 1) : e.key === 'ArrowUp' ? rowNear(rows, at, -1) : rows[at + (e.key === 'ArrowRight' ? 1 : -1)]
      if (!next) return
      e.preventDefault()
      next.focus()
    } else if (e.key === 'Delete' && picked === null) {
      const v = sheets.flatMap((s) => s.sections.flatMap((x) => x.list)).find((x) => x.id === target.dataset.key)
      if (!v) return
      e.preventDefault()
      onRemove(v)
      const near = rows[at + 1] ?? rows[at - 1]
      near?.focus()
    }
  }
  const section = ({ kind, list, start }: SheetSection, mixed: boolean) => (
    <Rows key={kind} data-columns={columns ?? 'auto'} data-kind={kind} data-long={kind === 'word' ? undefined : ''}>
      {list.map((v, i) => (
        <Entry key={v.id} v={v} lazy={start + i < total - EAGER_TAIL} mixed={mixed} current={picked === null && current === v.id} picked={picked ? picked.has(v.id) : null} onOpen={onOpen} onMenu={onMenu} />
      ))}
    </Rows>
  )
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 键盘从里面的按钮冒上来，这里只是统一处理
    <div onKeyDown={onKeyDown}>
      {sheets.map((sheet) => {
        const mixed = sheet.samples > 0 && sheet.samples < sheet.count
        return (
          <Paper key={sheet.key} style={sheet.first.book ? faceStyle(faceOf(sheet.first.book)) : undefined}>
            <SheetTitle {...sheet} />
            <div>
              {sheet.sections.length > 1
                ? sheet.sections.flatMap((s) => [
                    <h3 key={`${s.kind}-title`}>
                      {t(`kind.${s.kind}`)}
                      <small>{s.list.length}</small>
                    </h3>,
                    section(s, mixed),
                  ])
                : sheet.sections.map((s) => section(s, mixed))}
            </div>
          </Paper>
        )
      })}
    </div>
  )
}
