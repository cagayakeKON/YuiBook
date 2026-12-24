import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { type KeyboardEvent, type MouseEvent, memo, type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { around, type FavoriteView, faceOf, favoriteMatch } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, radius, role, typeSize, wellColor } from '../../theme/index.ts'
import { BookText, faceStyle, holdable, Icon, IconButton, Marked, type Point, Pressable, Seal, useLongPress } from '../../ui/index.ts'
import { player } from '../player/index.ts'
import { clipFor } from './actions.ts'
import { useFavorites } from './store.ts'

const Group = styled('section')({ marginTop: 18, '& + &': { marginTop: 32 }, '& > ul': { borderRadius: radius.inner, overflow: 'hidden', display: 'grid', gap: 2 } })
const Title = styled('h2')(({ theme }) => ({
  ...theme.typography.h3,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  marginBottom: 8,
  minHeight: 40,
  '& > span': ellipsis,
  '& > small': { ...theme.typography.button, flex: 'none', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& > svg': { width: 36, height: 36, padding: 7, borderRadius: corner.panel, background: role('surface-container-high'), color: role('on-surface-variant') },
}))
const Row = styled('li')({
  ...holdable,
  display: 'flex',
  alignItems: 'center',
  background: role('paper'),
  borderRadius: radius.joint,
  paddingRight: 8,
  transition: 'background-color .2s',
  // 很长的列表里，看不见的行先不画
  contentVisibility: 'auto',
  containIntrinsicSize: 'auto 88px',
  '@media (hover: hover)': { '&:hover': { background: `color-mix(in srgb, ${role('primary-container')} 40%, ${role('paper')})` } },
  // 选中的一行整行换颜色，里面的小字跟着变
  '&[data-on]': { background: role('primary-container'), color: role('on-primary-container'), '--icon-fg': 'currentColor', '--quiet': 'currentColor', '--tag': 'color-mix(in srgb, currentColor 12%, transparent)' },
})
const Body = styled(Pressable)(({ theme }) => ({
  position: 'relative',
  flex: 1,
  display: 'grid',
  gridTemplateColumns: 'minmax(0,9.5em) minmax(0,1fr)',
  gridTemplateRows: 'auto 1fr',
  gap: '0 16px',
  padding: '14px 8px 14px 20px',
  borderRadius: radius.joint,
  minHeight: 60,
  backgroundImage: 'none',
  fontSize: typeSize.body,
  scrollMargin: '132px 0 24px',
  overflowWrap: 'anywhere',
  '--quiet-color': `var(--quiet, ${role('on-surface-variant')})`,
  '& > .word': { gridRow: '1/3', '& > b': { fontSize: typeSize.titleSmall, lineHeight: '28px', fontWeight: 600 }, '& > small': { display: 'block', fontSize: typeSize.caption, lineHeight: '24px', color: 'var(--quiet-color)' } },
  '& > .meaning': { lineHeight: '28px', ...lineClamp(2) },
  '& > .line': { gridColumn: 2, fontSize: typeSize.bodySmall, lineHeight: '24px', color: 'var(--quiet-color)', ...ellipsis, '& mark': { color: role('primary'), fontWeight: 600 } },
  '& > .extra': { gridColumn: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4, fontSize: typeSize.caption, lineHeight: '22px', color: 'var(--quiet-color)' },
  '& > .extra > i': { flex: 'none', maxWidth: '100%', ...ellipsis, padding: '0 9px', borderRadius: corner.pillSmall, background: `var(--tag, ${wellColor})` },
  '& > .extra > span': { ...ellipsis, '& > svg': { display: 'inline', verticalAlign: -2, marginRight: 5 } },
  '& > .extra > i + span': { marginLeft: 4 },
  // 句子和语法比较长，一栏排下来
  '&[data-long]': {
    gridTemplateColumns: 'minmax(0,1fr)',
    '& > span': { gridColumn: '1 !important', gridRow: 'auto !important' },
    '&[data-kind=sentence] > .word > b': { fontSize: typeSize.subtitle, lineHeight: '30px', fontWeight: 500 },
    '&[data-kind=sentence] > .meaning': { color: 'var(--quiet-color)' },
  },
  [theme.containerQueries('page').down(390)]: { '&&:not([data-long])': { gridTemplateColumns: 'minmax(0,1fr)', gap: 2, '& > span': { gridColumn: '1 !important', gridRow: 'auto !important' }, '& > .word > small': { display: 'inline', marginLeft: 6 } } },
  '&[aria-pressed]': { paddingLeft: 58, borderRadius: 0 },
  // 手机上原句自己占一整行，收藏的词才看得到
  [theme.containerQueries('page').down(620)]: {
    '&:not([data-long])': { gridTemplateRows: 'auto', '& > .word': { gridRow: 1 }, '& > .line, & > .extra': { gridColumn: '1/-1' }, '& > .line': { marginTop: 2 } },
  },
}))
const Check = styled('i')({
  position: 'absolute',
  left: 20,
  top: 16,
  width: 24,
  height: 24,
  borderRadius: corner.row,
  display: 'grid',
  placeItems: 'center',
  boxShadow: `inset 0 0 0 2px ${role('outline')}`,
  transition: 'background-color .15s',
  '& > svg': { strokeWidth: 3, opacity: 0 },
  '[aria-pressed=true] > &': { background: role('primary'), color: role('on-primary'), boxShadow: 'none', '& > svg': { opacity: 1 } },
})

interface ItemProps {
  v: FavoriteView
  /** 宽屏右边正在看它 */
  current: boolean
  /** 正在选多条时，这一条选中了没有 */
  picked: boolean | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
}
const Item = memo(function Item({ v, current, picked, onOpen, onMenu }: ItemProps) {
  const { t } = useTranslation(['common', 'favorites'])
  const match = useFavorites((s) => favoriteMatch(v, s.filter.query))
  const lang = language(v.lang)
  const hold = useLongPress()
  return (
    <Row data-on={current || picked || undefined} {...(picked === null && hold((place) => onMenu(v, place)))}>
      <Body data-testid={ids.favorites.item} data-id={v.text} data-key={v.id} data-kind={v.kind} data-long={v.kind === 'word' ? undefined : ''} aria-pressed={picked ?? undefined} aria-current={current || undefined} onClick={(e) => onOpen(v, e)}>
        {picked !== null && (
          <Check>
            <Icon name="check" size={16} />
          </Check>
        )}
        <span className="word">
          <BookText as="b" lang={lang}>
            {v.text}
          </BookText>
          {v.reading && v.reading !== v.text && (
            <BookText as="small" lang={lang}>
              {v.reading}
            </BookText>
          )}
        </span>
        <span className="meaning">{v.meaning}</span>
        {v.kind !== 'sentence' && v.line.length > 0 && (
          <BookText className="line" lang={lang}>
            <Marked parts={around(v.line, lang.space)} />
          </BookText>
        )}
        {(match || v.record.sample || v.note || v.tags.length > 0) && (
          <span className="extra">
            {match && <i>{t(`favorites:match.${match}`)}</i>}
            {v.record.sample && <i>{t('favorites:sample')}</i>}
            {v.tags.map((tag) => (
              <i key={tag.id}>{tag.name}</i>
            ))}
            {v.notesDiffer && <i>{t('favorites:note.twoShort')}</i>}
            {v.note && (
              <span>
                <Icon name="note" size={15} />
                {v.note}
              </span>
            )}
          </span>
        )}
      </Body>
      {picked === null && <IconButton testId={ids.favorites.itemPlay} data-id={v.text} icon="play" iconSize={20} label={t('action.listen')} onClick={() => player.playClips([clipFor(v)])} />}
    </Row>
  )
})

interface GroupView {
  key: string
  list: FavoriteView[]
}
function groupsOf(list: FavoriteView[]): GroupView[] {
  const groups = new Map<string, FavoriteView[]>()
  for (const v of list) {
    const key = v.book?.id ?? `~${v.bookTitle || v.record.by || v.record.source.from}`
    const group = groups.get(key)
    if (group) group.push(v)
    else groups.set(key, [v])
  }
  return [...groups].map(([key, g]) => ({ key, list: g }))
}

interface FavoriteListProps {
  list: FavoriteView[]
  current: string | null
  picked: ReadonlySet<string> | null
  onOpen: ItemProps['onOpen']
  onMenu: ItemProps['onMenu']
  /** 上下键走到了这一条 */
  onWalk(v: FavoriteView): void
  onRemove(v: FavoriteView): void
  none: ReactNode
}
/** 按书分组。组的标题用那本书的颜色和印记 */
export function FavoriteList({ list, current, picked, onOpen, onMenu, onWalk, onRemove, none }: FavoriteListProps) {
  const { t } = useTranslation('favorites')
  const groups = useMemo(() => groupsOf(list), [list])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-key]')]
    const at = rows.indexOf(target)
    const viewOf = (el: HTMLElement | undefined) => list.find((v) => v.id === el?.dataset.key)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)]
      const v = viewOf(next)
      if (!next || !v) return
      e.preventDefault()
      next.focus()
      if (picked === null) onWalk(v)
    } else if (e.key === 'Delete' && picked === null) {
      const v = viewOf(target)
      if (!v) return
      e.preventDefault()
      onRemove(v)
      const near = rows[at + 1] ?? rows[at - 1]
      near?.focus()
    }
  }
  if (!list.length) return none
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 键盘从里面的按钮冒上来，这里只是统一处理
    <div onKeyDown={onKeyDown}>
      {groups.map(({ key, list: g }) => {
        const first = g[0] as FavoriteView
        const book = first.book
        return (
          <Group key={key} style={book ? faceStyle(faceOf(book)) : undefined}>
            <Title>
              {book ? <Seal face={faceOf(book)} size={36} /> : <Icon name={first.bookTitle ? 'library' : first.record.by ? 'spark' : first.record.source.from === 'own' ? 'edit' : 'ask'} />}
              {first.bookTitle ? <BookText lang={book?.lang ?? first.lang}>{first.bookTitle}</BookText> : <span>{first.record.by ? t('fromApp', { by: first.record.by }) : first.record.source.from === 'own' ? t('fromOwn') : t('fromLookup')}</span>}
              <small>{g.length}</small>
            </Title>
            <ul>
              {g.map((v) => (
                <Item key={v.id} v={v} current={picked === null && current === v.id} picked={picked ? picked.has(v.id) : null} onOpen={onOpen} onMenu={onMenu} />
              ))}
            </ul>
          </Group>
        )
      })}
    </div>
  )
}
