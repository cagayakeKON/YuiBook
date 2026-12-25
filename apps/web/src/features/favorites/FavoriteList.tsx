import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { wordClass } from '@yuibook/shared'
import { type KeyboardEvent, type MouseEvent, memo, type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { around, type FavoriteView, faceOf, favoriteMatch, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, radius, role, typeSize, wellColor, wordColors } from '../../theme/index.ts'
import { BookText, Button, faceStyle, holdable, Icon, IconButton, Marked, type Point, Seal, useLongPress } from '../../ui/index.ts'
import { player } from '../player/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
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
const Row = styled('li')(({ theme }) => ({
  ...holdable,
  position: 'relative',
  '--first': '11.5em',
  '--word-size': `${typeSize.titleSmall}px`,
  [theme.containerQueries('page').down(620)]: { '--first': '100%' },
  display: 'flex',
  alignItems: 'center',
  background: role('paper'),
  borderRadius: radius.joint,
  paddingRight: 8,
  transition: 'background-color .2s',
  '&[data-lazy]': { contentVisibility: 'auto', containIntrinsicSize: 'auto 100px' },
  '& > .actions': { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch', paddingBlock: 4 },
  '& > .actions:has(> :only-child)': { justifyContent: 'center' },
  '& > .actions > .MuiButton-root': { minHeight: 44, paddingInline: 6, fontSize: typeSize.caption, gap: 2, minWidth: 0 },
  '& > .actions .MuiButton-endIcon': { margin: 0 },
  // 选中的一行整行换颜色，里面的小字跟着变
  '&[data-on]': { background: role('primary-container'), color: role('on-primary-container'), '--icon-fg': 'currentColor', '--quiet': 'currentColor', '--tag': 'color-mix(in srgb, currentColor 12%, transparent)', '--mark-bg': role('paper') },
}))
/** 读音一行的高 */
const ABOVE = 18
const Body = styled('div')(({ theme }) => ({
  position: 'relative',
  textAlign: 'left',
  color: 'inherit',
  backgroundColor: 'transparent',
  border: 0,
  fontFamily: 'inherit',
  flex: 1,
  minWidth: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(0,var(--first)) minmax(0,1fr)',
  gridTemplateRows: 'auto auto auto 1fr',
  gap: '0 16px',
  padding: '14px 8px 14px 20px',
  borderRadius: radius.joint,
  minHeight: 60,
  backgroundImage: 'none',
  fontSize: typeSize.body,
  scrollMargin: '132px 0 24px',
  overflowWrap: 'anywhere',
  '--quiet-color': `var(--quiet, ${role('on-surface-variant')})`,
  ...wordColors(),
  '& > .reading': { gridRow: 1, gridColumn: 1, fontSize: typeSize.captionSmall, lineHeight: `${ABOVE}px`, color: 'var(--quiet-color)' },
  '& > .word': { gridRow: '2/5', gridColumn: 1, fontSize: 'var(--word-size)', lineHeight: '28px', fontWeight: 600 },
  '& > .word:has(> .speaker)': { display: 'flex', alignItems: 'flex-start', gap: 4, minWidth: 0 },
  '& > .word > .speaker': { flex: 'none', display: 'flex', marginBlock: -8 },
  '& > .word > .speaker button::after': { inset: 0 },
  '& > .meaning': { gridRow: 2, gridColumn: 2, lineHeight: '28px', ...lineClamp(2), '& > span': { verticalAlign: 2, marginRight: 8 } },
  '& > .line': { gridColumn: 2, fontSize: typeSize.bodySmall, lineHeight: '24px', color: 'var(--quiet-color)', ...ellipsis, '& mark': { padding: '1px 3px', borderRadius: corner.joint, color: `var(--word, ${role('primary')})`, background: `var(--mark-bg, ${role('secondary-container')})`, fontWeight: 600 } },
  '& > .extra': { gridColumn: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4, fontSize: typeSize.caption, lineHeight: '22px', color: 'var(--quiet-color)' },
  '& > .extra > i': { flex: 'none', maxWidth: '100%', ...ellipsis, padding: '0 9px', borderRadius: corner.pillSmall, background: `var(--tag, ${wellColor})` },
  '& > .extra > span': { ...ellipsis, '& > svg': { display: 'inline', verticalAlign: -2, marginRight: 5 } },
  '& > .extra > i + span': { marginLeft: 4 },
  // 句子和语法比较长，一栏排下来
  '&[data-long]': {
    gridTemplateColumns: 'minmax(0,1fr)',
    '& > :is(.reading,.word,.meaning,.line,.extra)': { gridColumn: 1, gridRow: 'auto' },
    '&[data-kind=sentence] > .word': { fontSize: typeSize.subtitle, lineHeight: '30px', fontWeight: 500 },
    '&[data-kind=sentence] > .meaning': { color: 'var(--quiet-color)' },
  },
  // 窄栏按内容顺序排。没有读音时不留空行，避免例句或标签补到词头上方。
  [theme.containerQueries('page').down(620)]: {
    '&:not([data-long])': { gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'auto', '& > :is(.reading,.word,.meaning,.line,.extra)': { gridColumn: 1, gridRow: 'auto' }, '& > .line': { marginTop: 2 } },
  },
  '&[data-compact]': {
    padding: '9px 4px 9px 16px',
    '@media (max-width: 360px)': { paddingInline: '12px 0' },
    gap: '0 8px',
    alignItems: 'center',
    gridTemplateColumns: 'minmax(0,clamp(104px,52%,200px)) minmax(0,1fr)',
    gridTemplateRows: 'auto auto',
    '&:not([data-long]) > .reading': { gridColumn: 1, gridRow: 1 },
    '&:not([data-long]) > .word': { gridColumn: 1, gridRow: 2, fontSize: typeSize.subtitle },
    '&:not([data-long]) > .meaning': { gridColumn: 2, gridRow: '1/3', lineHeight: '22px', fontSize: typeSize.bodySmall },
    '&[data-long]': { gridTemplateColumns: 'minmax(0,1fr)' },
    '&[data-long] > .word': lineClamp(2),
  },
  '&[aria-pressed]': { cursor: 'pointer', paddingLeft: 58, borderRadius: 0 },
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
  lazy: boolean
  /** 宽屏右边正在看它 */
  current: boolean
  /** 正在选多条时，这一条选中了没有 */
  picked: boolean | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
}
const Item = memo(function Item({ v, lazy, current, picked, onOpen, onMenu }: ItemProps) {
  const { t } = useTranslation(['common', 'favorites'])
  const compact = useSettings((s) => s.compactFavorites)
  const match = useFavorites((s) => favoriteMatch(v, s.filter.query))
  const lang = language(v.lang)
  const hold = useLongPress()
  const { record, kind } = v
  const isWord = kind === 'word'
  // 收藏时不知道读音的，用词表里的，和阅读时的卡片一样
  const facts = useWordFacts(v.lang, { lemma: v.text, reading: v.reading, pos: record.pos, type: record.type })
  const said = v.reading || (isWord && facts.reading) || ''
  const reading = said !== v.text ? said : ''
  return (
    <Row data-lazy={lazy || undefined} data-on={current || picked || undefined} {...(picked === null && hold((place) => onMenu(v, place)))}>
      <Body
        as={picked === null ? 'div' : 'button'}
        data-testid={ids.favorites.item}
        data-id={v.text}
        data-key={picked !== null ? v.id : undefined}
        data-kind={v.kind}
        data-class={isWord ? wordClass(record) : undefined}
        data-long={isWord ? undefined : ''}
        data-compact={compact || undefined}
        aria-pressed={picked ?? undefined}
        aria-current={current || undefined}
        onClick={picked === null ? undefined : (e) => onOpen(v, e)}
      >
        {picked !== null && (
          <Check>
            <Icon name="check" size={16} />
          </Check>
        )}
        {reading && (
          <BookText as="small" className="reading" lang={lang}>
            {reading}
          </BookText>
        )}
        <span className="word">
          <BookText as="b" lang={lang}>
            {v.text}
          </BookText>
          {picked === null && isWord && (
            <span className="speaker">
              <SpeakWord testId={ids.favorites.itemSpeak} lang={v.lang} word={{ lemma: v.text, reading: v.reading, pos: record.pos, type: record.type }} unusual={v.unusual} />
            </span>
          )}
        </span>
        <span className="meaning">
          {isWord && !compact && <WordTags lang={v.lang} native={record.explainLang} word={{ lemma: v.text, reading: v.reading, pos: record.pos, type: record.type }} />}
          {v.meaning}
        </span>
        {!compact && v.kind !== 'sentence' && v.line.length > 0 && (
          <BookText className="line" lang={lang}>
            <Marked parts={around(v.line, lang.space)} />
          </BookText>
        )}
        {!compact && (match || v.record.sample || v.note || v.notesDiffer || v.tags.length > 0) && (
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
      {picked === null && (
        <div className="actions">
          <Button testId={ids.favorites.details} data-id={v.text} data-key={v.id} iconEnd="chevronRight" aria-label={t('favorites:openDetail', { word: v.text })} aria-expanded={current} onClick={(e) => onOpen(v, e)}>
            {t('favorites:details')}
          </Button>
          {!compact && <IconButton testId={ids.favorites.itemPlay} data-id={v.text} icon="play" iconSize={20} label={t('action.listen')} onClick={() => player.playClips([clipFor(v)])} />}
        </div>
      )}
    </Row>
  )
})

interface GroupView {
  key: string
  list: FavoriteView[]
  start: number
}
// 列表末尾提前排好约两屏。直接滚到清空示例按钮时，避免 WebKit 补画词卡后又把按钮推到屏幕外。
const EAGER_TAIL = 24
function groupsOf(list: FavoriteView[]): GroupView[] {
  const groups = new Map<string, FavoriteView[]>()
  for (const v of list) {
    const key = v.book?.id ?? `~${v.bookTitle || v.record.by || v.record.source.from}`
    const group = groups.get(key)
    if (group) group.push(v)
    else groups.set(key, [v])
  }
  let start = 0
  return [...groups].map(([key, items]) => {
    const group = { key, list: items, start }
    start += items.length
    return group
  })
}

interface FavoriteListProps {
  list: FavoriteView[]
  current: string | null
  picked: ReadonlySet<string> | null
  onOpen: ItemProps['onOpen']
  onMenu: ItemProps['onMenu']
  onRemove(v: FavoriteView): void
  none: ReactNode
}
/** 按书分组。组的标题用那本书的颜色和印记 */
export function FavoriteList({ list, current, picked, onOpen, onMenu, onRemove, none }: FavoriteListProps) {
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
      {groups.map(({ key, list: g, start }) => {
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
              {g.map((v, i) => (
                <Item key={v.id} v={v} lazy={start + i < list.length - EAGER_TAIL} current={picked === null && current === v.id} picked={picked ? picked.has(v.id) : null} onOpen={onOpen} onMenu={onMenu} />
              ))}
            </ul>
          </Group>
        )
      })}
    </div>
  )
}
