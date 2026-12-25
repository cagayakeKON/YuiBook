import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { wordClass } from '@yuibook/shared'
import { type KeyboardEvent, type MouseEvent, memo, type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { around, type FavoriteView, faceOf, favoriteMatch, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, radius, role, seedForThemeColor, typeSize, wellColor, wordColors } from '../../theme/index.ts'
import { BookText, Button, faceStyle, holdable, Icon, IconButton, Marked, type Point, Seal, useLongPress, useThemeColorPreview } from '../../ui/index.ts'
import { player } from '../player/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
import { clipFor } from './actions.ts'
import { useFavorites } from './store.ts'

/**
 * 一组是一叠纸，够宽时排成几栏：一行不会拉得太长，词、意思和「详情」总挨在一起。
 * 旁边开着详情时只排一栏。
 */
const Group = styled('section')({
  marginTop: 18,
  '& + &': { marginTop: 32 },
  '& > ul': {
    borderRadius: radius.inner,
    overflow: 'hidden',
    display: 'grid',
    gap: 2,
    gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(660px,34%)),1fr))',
    '&[data-compact]': { gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,max(430px,30%)),1fr))' },
    '[data-split] &, [data-picking] &': { gridTemplateColumns: 'minmax(0,1fr)' },
  },
})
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
/** 读音一行的高 */
const ABOVE = 18
/** 按这一行自己的宽度排版，一屏排几栏都一样 */
const NARROW = '@container favorite (max-width: 559px)'
/** 右边「详情」占的宽 */
const ACTION = 76
const Row = styled('li')({
  ...holdable,
  container: 'favorite / inline-size',
  position: 'relative',
  // 词头那一行的上边。意思和「详情」都对着这一行
  '--pad': '14px',
  '--head': 'var(--pad)',
  '&[data-above]': { '--head': `calc(var(--pad) + ${ABOVE}px)` },
  '&[data-compact]': { '--pad': '9px' },
  '--word-size': `${typeSize.titleSmall}px`,
  background: role('paper'),
  borderRadius: radius.joint,
  transition: 'background-color .2s',
  '&[data-lazy]': { contentVisibility: 'auto', containIntrinsicSize: 'auto 100px' },
  '&[data-lazy][data-compact]': { containIntrinsicSize: 'auto 64px' },
  '& > .actions': { position: 'absolute', top: 'calc(var(--head) + 14px - 22px)', right: 8, display: 'flex' },
  // 字长的语言在按钮里换行，不盖住左边的意思
  '& > .actions > .MuiButton-root': { height: 44, minHeight: 44, maxWidth: ACTION, paddingInline: 6, fontSize: typeSize.caption, lineHeight: '16px', whiteSpace: 'normal', textAlign: 'right', gap: 2, minWidth: 0 },
  '& > .actions .MuiButton-endIcon': { margin: 0 },
  // 选中的一行整行换颜色，里面的小字跟着变
  '&[data-on]': { background: role('primary-container'), color: role('on-primary-container'), '--icon-fg': 'currentColor', '--quiet': 'currentColor', '--tag': 'color-mix(in srgb, currentColor 12%, transparent)', '--mark-bg': role('paper') },
})
const Body = styled('div')({
  position: 'relative',
  textAlign: 'left',
  color: 'inherit',
  backgroundColor: 'transparent',
  border: 0,
  fontFamily: 'inherit',
  width: '100%',
  height: '100%',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,11.5em) minmax(0,1fr)',
  gridTemplateRows: 'auto auto 1fr',
  alignContent: 'start',
  gap: '0 20px',
  padding: `var(--pad) ${ACTION + 12}px var(--pad) 20px`,
  borderRadius: radius.joint,
  minHeight: 56,
  backgroundImage: 'none',
  fontSize: typeSize.body,
  scrollMargin: '132px 0 24px',
  overflowWrap: 'anywhere',
  '--quiet-color': `var(--quiet, ${role('on-surface-variant')})`,
  ...wordColors(),
  '& > .reading': { gridRow: 1, gridColumn: 1, fontSize: typeSize.captionSmall, lineHeight: `${ABOVE}px`, color: 'var(--quiet-color)' },
  '& > .word': { gridRow: '2/4', gridColumn: 1, fontSize: 'var(--word-size)', lineHeight: '28px', fontWeight: 600 },
  '& > .word:has(> .speaker)': { display: 'flex', alignItems: 'flex-start', gap: 4, minWidth: 0 },
  '& > .word > .speaker': { flex: 'none', display: 'flex', marginBlock: -8 },
  '& > .word > .speaker button::after': { inset: 0 },
  '& > .meaning': { gridRow: 2, gridColumn: 2, lineHeight: '28px', ...lineClamp(2), '& > span': { verticalAlign: 2, marginRight: 8 } },
  // 原句和它的播放按钮是一体的，标签跟在后面，放不下时换行
  '& > .below': { gridRow: 3, gridColumn: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px', marginTop: 4, minWidth: 0 },
  '& .example': { display: 'flex', alignItems: 'center', gap: 2, minWidth: 0, maxWidth: '100%', marginLeft: -12, '& > button': { flex: 'none', marginBlock: -10 } },
  '& .line': { minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', color: 'var(--quiet-color)', ...ellipsis, '& mark': { padding: '1px 3px', borderRadius: corner.joint, color: `var(--word, ${role('primary')})`, background: `var(--mark-bg, ${role('secondary-container')})`, fontWeight: 600 } },
  '& .extra': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0, maxWidth: '100%', fontSize: typeSize.caption, lineHeight: '22px', color: 'var(--quiet-color)' },
  '& .extra > i': { flex: 'none', maxWidth: '100%', ...ellipsis, padding: '0 9px', borderRadius: corner.pillSmall, background: `var(--tag, ${wellColor})` },
  '& .extra > span': { ...ellipsis, '& > svg': { display: 'inline', verticalAlign: -2, marginRight: 5 } },
  '& .extra > i + span': { marginLeft: 4 },
  // 句子和语法比较长，一栏排下来
  '&[data-long]': {
    gridTemplateColumns: 'minmax(0,1fr)',
    gridTemplateRows: 'auto',
    '& > :is(.reading,.word,.meaning,.below)': { gridColumn: 1, gridRow: 'auto' },
    '&[data-kind=sentence] > .word': { fontSize: typeSize.subtitle, lineHeight: '30px', fontWeight: 500 },
    '&[data-kind=sentence] > .meaning': { color: 'var(--quiet-color)' },
  },
  // 窄栏按内容顺序排。只有词头那几行给「详情」让位置，原句和标签用整行的宽度
  [NARROW]: {
    '&:not([data-compact])': {
      paddingInline: '20px 16px',
      gridTemplateColumns: 'minmax(0,1fr)',
      gridTemplateRows: 'auto',
      '& > :is(.reading,.word,.meaning,.below)': { gridColumn: 1, gridRow: 'auto' },
      '& > :is(.reading,.word)': { marginRight: ACTION },
      '&[data-kind=sentence] > .meaning': { marginRight: 0 },
    },
  },
  '&[data-compact]': {
    gap: '0 12px',
    paddingInline: `16px ${ACTION + 8}px`,
    gridTemplateColumns: 'minmax(0,52%) minmax(0,1fr)',
    gridTemplateRows: 'auto auto',
    '&:not([data-long]) > .word': { gridRow: 2, gap: 0 },
    '&:not([data-long]) > .word > :first-child': { fontSize: typeSize.subtitle },
    '& > .word > .speaker': { marginRight: -8 },
    '& > .meaning': { display: 'block', overflow: 'visible', lineHeight: '22px', paddingTop: 3, fontSize: typeSize.bodySmall },
    '&[data-long]': { gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'auto' },
    '&[data-long] > .word': lineClamp(3),
    '@container favorite (max-width: 340px)': { paddingInline: `12px ${ACTION}px`, gap: '0 8px' },
  },
  '&[aria-pressed]': { cursor: 'pointer', paddingLeft: 58, paddingRight: 16, borderRadius: 0, '& > :is(.reading,.word)': { marginRight: 0 }, '& .example': { marginLeft: 0 } },
})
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
  const example = v.kind !== 'sentence' && v.line.length > 0
  // 词旁边的喇叭念这个词，这里放的是原句。没有原句的词，喇叭就够了
  const heard = picked === null && (!isWord || example)
  const extras = !!match || !!v.record.sample || !!v.note || v.notesDiffer || v.tags.length > 0
  return (
    <Row data-lazy={lazy || undefined} data-on={current || picked || undefined} data-above={reading ? '' : undefined} data-compact={compact || undefined} {...(picked === null && hold((place) => onMenu(v, place)))}>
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
        {!compact && (example || heard || extras) && (
          <span className="below">
            {(example || heard) && (
              <span className="example">
                {heard && <IconButton testId={ids.favorites.itemPlay} data-id={v.text} icon="play" iconSize={20} label={t('action.listen')} onClick={() => player.playClips([clipFor(v)])} />}
                {example && (
                  <BookText className="line" lang={lang}>
                    <Marked parts={around(v.line, lang.space)} />
                  </BookText>
                )}
              </span>
            )}
            {extras && (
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
          </span>
        )}
      </Body>
      {picked === null && (
        <div className="actions">
          <Button testId={ids.favorites.details} data-id={v.text} data-key={v.id} iconEnd="chevronRight" aria-label={t('favorites:openDetail', { word: v.text })} aria-expanded={current} onClick={(e) => onOpen(v, e)}>
            {t('favorites:details')}
          </Button>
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

/** 上一行、下一行。排成几栏时留在同一栏里，没有就到隔壁的那一条 */
function rowNear(rows: HTMLElement[], at: number, step: 1 | -1): HTMLElement | undefined {
  const here = rows[at]?.getBoundingClientRect()
  for (let i = at + step; here && rows[i]; i += step) {
    const box = (rows[i] as HTMLElement).getBoundingClientRect()
    if (Math.abs(box.left - here.left) < 8) return rows[i]
  }
  return rows[at + step]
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
  const compact = useSettings((s) => s.compactFavorites)
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const fixedColor = seedForThemeColor(previewColor ?? themeColor) !== null
  const groups = useMemo(() => groupsOf(list), [list])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')
    if (!target) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-key]')]
    const at = rows.indexOf(target)
    const viewOf = (el: HTMLElement | undefined) => list.find((v) => v.id === el?.dataset.key)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = rowNear(rows, at, e.key === 'ArrowDown' ? 1 : -1)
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
          <Group key={key} style={!fixedColor && book ? faceStyle(faceOf(book)) : undefined}>
            <Title>
              {book ? <Seal face={faceOf(book)} size={36} /> : <Icon name={first.bookTitle ? 'library' : first.record.by ? 'spark' : first.record.source.from === 'own' ? 'edit' : 'ask'} />}
              {first.bookTitle ? <BookText lang={book?.lang ?? first.lang}>{first.bookTitle}</BookText> : <span>{first.record.by ? t('fromApp', { by: first.record.by }) : first.record.source.from === 'own' ? t('fromOwn') : t('fromLookup')}</span>}
              <small>{g.length}</small>
            </Title>
            <ul data-compact={compact || undefined}>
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
