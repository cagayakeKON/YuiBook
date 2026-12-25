import { styled } from '@mui/material/styles'
import { wordClass } from '@yuibook/shared'
import { type CSSProperties, type MouseEvent, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, favoriteMatch, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, radius, role, typeSize, wellColor, wordColors } from '../../theme/index.ts'
import { Button, holdable, Icon, type Point, useLongPress } from '../../ui/index.ts'
import { BROAD, type EntryProps, quiet, SMALL, WIDE } from './entryParts.tsx'
import { GrammarEntry, grammarLook } from './GrammarEntry.tsx'
import { SentenceEntry, sentenceLook } from './SentenceEntry.tsx'
import { useFavorites } from './store.ts'
import { WordEntry, wordLook } from './WordEntry.tsx'

/** 「详情」两个字有多宽：各种语言写出来长短不一样，照着留出位置 */
const labelWidth = (label: string): number => Math.ceil([...label].reduce((n, c) => n + (c > '\u2e80' ? 13 : 6.6), 0))
/** 最后一行右边留给「详情」的宽：字，加上箭头和空 */
const open = (rest: number) => `calc(var(--open) + ${rest}px)`
const inside = (rest: number) => `calc(var(--x) + var(--open) + ${rest}px)`
/** 一条，照它自己的宽度排，一屏排几栏都一样。条和条之间只有一道细线，不各画各的卡片 */
const Cell = styled('li')({
  ...holdable,
  container: 'favorite / inline-size',
  position: 'relative',
  isolation: 'isolate',
  '--y': '16px',
  '&[data-compact]': { '--y': '10px' },
  marginTop: -1,
  '&::before': { content: '""', position: 'absolute', inset: '0 var(--x) auto', height: 1, background: role('outline-variant') },
  '&[data-lazy]': { contentVisibility: 'auto', containIntrinsicSize: 'auto 140px' },
  '&[data-lazy][data-compact]': { containIntrinsicSize: 'auto 68px' },
  // 正在看的、选中的，整条垫一块颜色，里面的小字跟着变
  '&[data-on]': { color: role('on-primary-container'), '--quiet': 'currentColor', '--icon-fg': 'currentColor', '--tag': 'color-mix(in srgb, currentColor 12%, transparent)', '--hit': role('paper') },
  '&[data-on]::after': { content: '""', position: 'absolute', zIndex: -1, inset: '5px 4px 4px', borderRadius: radius.row, background: role('primary-container') },
})
const Details = styled(Button)({
  position: 'absolute',
  right: 'calc(var(--x) - 12px)',
  bottom: 'calc(var(--y) - 10px)',
  height: 44,
  minHeight: 44,
  minWidth: 0,
  padding: '0 10px 0 12px',
  fontSize: typeSize.caption,
  '--text-fg': quiet,
  '&::after': { inset: 0 },
  '& > .MuiButton-endIcon': { margin: '0 0 0 1px', '& > svg': { width: 18, height: 18 } },
  // 够宽、紧凑时，和第一行字对齐
  [WIDE]: { bottom: 'auto', top: 'calc(var(--y) - 9px)', 'li:not([data-compact]):has(.reading) > &&': { top: 'calc(var(--y) + 9px)' } },
  'li[data-compact] > &&': { bottom: 'auto', top: 'calc(var(--y) - 9px)' },
  [SMALL]: { 'li[data-compact] > &&': { top: 'auto', bottom: 'calc(var(--y) - 10px)' } },
})
const Body = styled('div')({
  position: 'relative',
  // 选多条时整条是按钮，浏览器会把按钮里的字上下居中。用格子排，旁边的一条更高时字也留在上面
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  alignContent: 'start',
  width: '100%',
  height: '100%',
  padding: 'var(--y) var(--x)',
  border: 0,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  overflowWrap: 'anywhere',
  ...wordColors(),
  '&[aria-pressed]': { cursor: 'pointer', borderRadius: radius.row, outlineOffset: -4 },
  '& mark': { borderRadius: corner.joint, background: `var(--hit, ${role('primary-container')})`, boxShadow: `0 0 0 1px var(--hit, ${role('primary-container')})` },
  '& > span': { display: 'block', position: 'relative', minWidth: 0 },
  // 右上角一直是声音，选多条时换成勾
  '& > .head': { paddingRight: 36 },
  '& > .head > .sound': { position: 'absolute', top: -10, right: -12, '--icon-fg': quiet, '& button::after': { inset: 0 }, '& button[data-state=sounding]': { '--icon-fg': `var(--word, ${role('primary')})` } },
  '& .reading': { display: 'block', fontSize: typeSize.captionSmall, lineHeight: '18px', color: quiet },
  '& .word': { display: 'block', fontWeight: 600 },
  '& > .text': { marginTop: 4 },
  '& .meaning': { ...lineClamp(4), fontSize: typeSize.body, lineHeight: '26px', '& > [data-tinted]': { verticalAlign: 2, marginRight: 8 } },
  '& .missing': { color: quiet, opacity: 0.8 },
  '& .example': { display: 'block', position: 'relative', marginTop: 4, paddingLeft: 24, '& button': { position: 'absolute', left: -14, top: -10, '--icon-fg': quiet, '&::after': { inset: 0 }, '&[data-state=sounding]': { '--icon-fg': `var(--word, ${role('primary')})` } } },
  '& .line': { ...lineClamp(2), fontSize: typeSize.bodySmall, lineHeight: '24px', color: quiet, '&:not([data-hit]) > mark': { background: 'none', boxShadow: 'none', color: `var(--word, ${role('primary')})`, fontWeight: 600 } },
  '& .tail': {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '4px 10px',
    marginTop: 6,
    fontSize: typeSize.caption,
    lineHeight: '22px',
    color: quiet,
    fontVariantNumeric: 'tabular-nums',
    '& > i': { maxWidth: '100%', padding: '0 9px', borderRadius: corner.pillSmall, background: `var(--tag, ${wellColor})` },
    '& > b': { fontWeight: 500, color: role('error') },
  },
  '& .note': { display: 'flex', gap: 6, marginTop: 6, fontSize: typeSize.caption, lineHeight: '22px', color: quiet, '& > svg': { flex: 'none', marginTop: 4 }, '& > span': lineClamp(2) },
  // 「详情」和最后一行字并排，字不写到它下面去
  '& > .text > :last-child': { paddingRight: open(38) },
  '&[data-compact]': { paddingRight: inside(34), '& > .text': { marginTop: 0 }, '& .meaning': { ...lineClamp(2), fontSize: typeSize.bodySmall, lineHeight: '22px' }, '& > .text > :last-child': { paddingRight: 0 } },
  '&[data-kind=word]': wordLook,
  '&[data-kind=sentence]': sentenceLook,
  '&[data-kind=grammar]': grammarLook,
  [WIDE]: {
    '&:not([data-compact])': {
      display: 'grid',
      gridTemplateColumns: 'minmax(0,clamp(180px,28cqi,248px)) minmax(0,1fr)',
      columnGap: 28,
      alignItems: 'start',
      alignContent: 'start',
      paddingRight: inside(46),
      '& > .text': { marginTop: 0 },
      '& > .text > :last-child': { paddingRight: 0 },
      // 例句和笔记在「详情」下面，可以一直写到边上
      '& > .text > :is(.example,.note)': { marginRight: 'calc(var(--open) * -1 - 46px)' },
    },
    // 紧凑时词和意思也左右排，一条只占一行
    '&[data-compact]': { display: 'grid', gridTemplateColumns: 'minmax(0,clamp(200px,36cqi,320px)) minmax(0,1fr)', columnGap: 28, alignItems: 'baseline', paddingRight: inside(46) },
  },
  [BROAD]: {
    '&:not([data-compact]) > .text': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) fit-content(40%)', columnGap: 24, '& > *': { gridColumn: '1/-1' }, '& > .meaning': { gridColumn: 1 }, '& > .tail': { gridArea: '1/2', alignSelf: 'start', justifyContent: 'end', marginTop: 2 } },
  },
  [SMALL]: {
    '&&': { paddingRight: 'var(--x)', paddingBottom: 'calc(var(--y) + 28px)' },
    '&& > .text > :last-child': { paddingRight: 0 },
    // 最后一行是标签时，「详情」就在它的右边，不另占一行
    '&&:has(> .text > .tail:last-child)': { paddingBottom: 'var(--y)', '& .tail': { paddingRight: open(34), minHeight: 24, '& > i': ellipsis } },
  },
})
const Check = styled('i')({
  position: 'absolute',
  top: 'var(--y)',
  right: 'var(--x)',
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
const LOOKS = { word: WordEntry, sentence: SentenceEntry, grammar: GrammarEntry } as const

interface EntryRowProps {
  v: FavoriteView
  lazy: boolean
  mixed: boolean
  /** 宽屏右边正在看它 */
  current: boolean
  /** 正在选多条时，这一条选中了没有 */
  picked: boolean | null
  onOpen(v: FavoriteView, event: MouseEvent): void
  onMenu(v: FavoriteView, place: Point): void
}
/** 一条收藏：外面这一层三种都一样，里面各有各的样子 */
export const Entry = memo(function Entry({ v, lazy, mixed, current, picked, onOpen, onMenu }: EntryRowProps) {
  const { t } = useTranslation('favorites')
  const compact = useSettings((s) => s.compactFavorites)
  const query = useFavorites((s) => s.filter.query.trim())
  const match = favoriteMatch(v, query)
  const hold = useLongPress()
  const picking = picked !== null
  const Look = LOOKS[v.kind]
  const props: EntryProps = { v, compact, query, match, picking, mixed }
  return (
    <Cell style={{ '--open': `${labelWidth(t('details'))}px` } as CSSProperties} data-card={v.id} data-lazy={lazy || undefined} data-on={current || picked || undefined} data-compact={compact || undefined} {...(!picking && hold((place) => onMenu(v, place)))}>
      <Body
        as={picking ? 'button' : 'div'}
        data-testid={ids.favorites.item}
        data-id={v.text}
        data-key={picking ? v.id : undefined}
        data-kind={v.kind}
        data-class={v.kind === 'word' ? wordClass(v.record) : undefined}
        data-compact={compact || undefined}
        aria-pressed={picked ?? undefined}
        aria-current={current || undefined}
        onClick={picking ? (e) => onOpen(v, e) : undefined}
      >
        <Look {...props} />
        {picking && (
          <Check className="check">
            <Icon name="check" size={16} />
          </Check>
        )}
      </Body>
      {!picking && (
        <Details testId={ids.favorites.details} data-id={v.text} data-key={v.id} iconEnd="chevronRight" aria-label={t('openDetail', { word: v.text })} aria-expanded={current} onClick={(e) => onOpen(v, e)}>
          {t('details')}
        </Details>
      )}
    </Cell>
  )
})
