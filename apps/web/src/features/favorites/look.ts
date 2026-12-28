import type { CSSObject } from '@mui/material/styles'
import { corner, ellipsis, fonts, lineClamp, role, typeSize, wordColors } from '../../theme/index.ts'

export { phonePaper } from '../../theme/index.ts'

/**
 * 一条照它自己的宽度排，一屏排几栏都一样：
 * 够宽时单词还写出自哪本书；平时词、意思、喇叭、「详情」左右排；窄一点意思到下一行；
 * 手机上排两栏时，喇叭在右上角，词性在左下角，「详情」在右下角。
 */
const ROOMY = '@container favorite (min-width: 640px)'
const SNUG = '@container favorite (max-width: 365px)'
const NARROW = '@container favorite (min-width: 213px) and (max-width: 289px)'
const TINY = '@container favorite (max-width: 212px)'
export const quiet = role('on-surface-variant')
/** 条和条之间、几块之间的细线。比输入框的边再淡一点 */
export const RULE = `color-mix(in srgb, ${role('outline-variant')} 58%, transparent)`
const hidden: CSSObject = { display: 'none' }

const word: CSSObject = {
  // 词这一栏多宽。词比它长，就自己占一行，意思换到下面去，不缩小、也不断开
  '--term': 'clamp(120px,39.5cqi,178px)',
  '& .main': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '3px 4px' },
  '& .lemma': { flex: '0 0 auto', minWidth: 'min(100%,var(--term))', maxWidth: '100%', paddingRight: 4 },
  '& .meaning': { flex: '1 1 0', minWidth: 'calc(100% - var(--term) - 5px)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '3px 8px' },
  // 平时标签在上、意思在下；意思自己占一整行时，两样写在同一行
  '& .gloss': { flex: '1 1 calc((85cqi - 84px - 100%) * 999)' },
}
const piece: CSSObject = {
  '& .main': { display: 'block' },
  '& .text': { ...lineClamp(2), fontSize: typeSize.bodyLarge, lineHeight: 1.7, fontWeight: 500 },
  '&[data-kind=grammar] .text': { color: role('primary'), fontWeight: 600 },
  '& .text > i': { marginRight: 8, fontFamily: fonts.ui, fontSize: typeSize.captionSmall, fontWeight: 400, color: quiet, verticalAlign: 1 },
  '& .translation': { ...lineClamp(2), marginTop: 2, fontSize: typeSize.caption, lineHeight: '22px', color: quiet },
}

export const rowLook: CSSObject = {
  position: 'relative',
  display: 'grid',
  gridTemplate: '"main sound open" auto / minmax(0,1fr) 41px auto',
  columnGap: 4,
  alignItems: 'center',
  alignContent: 'center',
  width: '100%',
  minHeight: 76,
  margin: 0,
  padding: '11px 0 11px 3px',
  border: 0,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  overflowWrap: 'anywhere',
  ...wordColors(),
  '&[aria-pressed]': { cursor: 'pointer', outlineOffset: -3, borderRadius: corner.row },
  '& mark': { borderRadius: corner.joint, background: role('primary-container'), boxShadow: `0 0 0 1px ${role('primary-container')}` },
  '& .main': { gridArea: 'main', minWidth: 0 },
  '& .lemma': { display: 'grid', gap: 2 },
  '& .reading': { fontSize: typeSize.captionSmall, lineHeight: '18px', color: quiet },
  '& .word': { fontSize: typeSize.titleMedium, lineHeight: '26px', fontWeight: 600, color: `var(--word, ${role('on-surface')})`, hyphens: 'auto' },
  '& .gloss': { ...lineClamp(2), minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '24px' },
  // 长释义仍按原文占位，连同截断的省略号一起隐藏。灰条始终只有一行高。
  '& button.gloss': { color: 'transparent' },
  '& .gloss::before': { top: '50%', bottom: 'auto', height: 20, marginTop: -10 },
  '& .missing': { color: quiet },
  '& .flag': { marginRight: 6, fontSize: typeSize.captionSmall, fontWeight: 500, color: role('error') },
  '& .origin': { display: 'flex', gridColumn: '1 / -1', alignItems: 'center', gap: 8, minWidth: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: quiet },
  '& .context': { ...ellipsis, flex: 1, minWidth: 0 },
  '& .badge': { ...ellipsis, maxWidth: '8em', background: role('surface'), borderRadius: corner.small, paddingInline: 5 },
  // 看得见的小，点得到的都不小于 44
  '& .sound': { gridArea: 'sound', justifySelf: 'center', '--icon-fg': quiet, '& button': { width: 41, height: 41, '&::after': { inset: '-2px -3px' } }, '& button[data-state=sounding]': { '--icon-fg': `var(--word, ${role('primary')})` } },
  '& .open': { gridArea: 'open', position: 'relative', justifySelf: 'end', minWidth: 44, height: 40, padding: '0 0 0 5px', fontSize: typeSize.captionSmall, lineHeight: '20px', '&::after': { inset: '-2px 0' }, gap: 1, '& > .MuiButton-endIcon': { margin: '0 -3px 0 0', '& > svg': { width: 16, height: 16 } } },
  '&[data-kind=word]': word,
  '&:not([data-kind=word])': piece,
  // 复习时给标签独立留位。没有标签或已经揭晓的行也沿用相同的排法。
  '@container favorite (min-width: 213px)': {
    '[data-review-tags] &[data-kind=word] .meaning': {
      display: 'grid',
      gridTemplateColumns: 'min(5.5rem, 48%) minmax(0, 1fr)',
      '& [data-tinted]': { justifySelf: 'start', minWidth: 0, whiteSpace: 'normal' },
      '& .gloss': { gridColumn: 2 },
      // 多栏下，词头旁边只够把标签和释义上下排。
      '@container favorite (290px <= width < 640px)': {
        gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateRows: 'minmax(20px, auto) auto',
        '& .gloss': { gridArea: '2 / 1' },
      },
    },
  },
  [ROOMY]: {
    '&[data-kind=word]': {
      gridTemplate: '"lemma meaning sound open" auto / minmax(180px,28%) minmax(0,1fr) 44px auto',
      columnGap: 14,
      '& .main': { display: 'contents' },
      '& .lemma': { gridArea: 'lemma', minWidth: 0 },
      '& .meaning': { gridArea: 'meaning', minWidth: 0, flexWrap: 'nowrap', columnGap: 12 },
      '& .gloss': { flex: '1 1 0' },
    },
    '&[data-kind=word][data-origin=source]': { gridTemplate: '"lemma meaning origin sound open" auto / minmax(180px,28%) minmax(0,1fr) 8em 44px auto', '& .origin': { gridArea: 'origin' } },
  },
  [SNUG]: {
    gridTemplateColumns: 'minmax(0,1fr) 39px auto',
    columnGap: 2,
    minHeight: 68,
    padding: '10px 0',
    '&[data-kind=word]': { '--term': '34cqi' },
    '& .word': { fontSize: typeSize.subtitleLarge, lineHeight: '24px' },
    '& .gloss': { fontSize: typeSize.caption, lineHeight: '22px' },
    '& .sound button': { width: 39 },
    '& .open': { paddingLeft: 1 },
  },
  [NARROW]: {
    '&[data-kind=word]': {
      gridTemplate: '"lemma sound" auto "meaning open" auto / minmax(0,1fr) auto',
      gap: '4px',
      minHeight: 90,
      padding: '11px 0',
      '& .main': { display: 'contents' },
      '& .lemma': { gridArea: 'lemma', minWidth: 0 },
      '& .meaning': { gridArea: 'meaning', minWidth: 0, flexWrap: 'nowrap', gap: 6 },
      '& .gloss': { flex: '1 1 0' },
      '& .sound': { justifySelf: 'end', margin: '-6px 0' },
      '& .open': { margin: '-7px 0' },
    },
    '&:not([data-kind=word])': { gridTemplate: '"main sound" auto "main open" auto / minmax(0,1fr) auto', '& .sound': { justifySelf: 'end' } },
  },
  [TINY]: {
    alignItems: 'start',
    alignContent: 'stretch',
    height: '100%',
    '&[data-kind=word]': {
      // 一行里几条的最下面对齐，词再长也只往下写
      gridTemplate: '"lemma lemma" auto "meaning meaning" 1fr "tag open" auto / minmax(0,1fr) auto',
      gap: '2px 0',
      minHeight: 109,
      padding: '10px 0 1px',
      '& .main, & .meaning': { display: 'contents' },
      '& .lemma': { gridArea: 'lemma', minWidth: 0, gap: 0, paddingRight: 0, '& > :first-of-type': { paddingRight: 34 } },
      '& .word': { fontSize: typeSize.subtitle },
      '& .gloss': { gridArea: 'meaning', lineHeight: '21px' },
      '& [data-tinted]': { gridArea: 'tag', alignSelf: 'center', justifySelf: 'start' },
      '& .sound, & .check': { position: 'absolute', top: 0, right: -6 },
    },
    '&:not([data-kind=word])': {
      gridTemplate: '"main main" 1fr "sound open" auto / minmax(0,1fr) auto',
      padding: '10px 0 1px',
      '& .text': { fontSize: typeSize.bodySmall, lineHeight: 1.6, display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
      '& .translation': { fontSize: typeSize.captionSmall, lineHeight: '20px', display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
      '& .sound': { justifySelf: 'start', marginLeft: -11 },
    },
    '& .open': { height: 40 },
  },
  '[data-paired] &[data-kind]:not([data-kind=word])': {
    height: '100%',
    alignItems: 'start',
    alignContent: 'space-between',
    gridTemplate: '"main main" 1fr "sound open" auto / minmax(0,1fr) auto',
    padding: '10px 0 2px',
    '& .text': { fontSize: typeSize.bodySmall, lineHeight: 1.55, display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
    '& .translation': { fontSize: typeSize.captionSmall, lineHeight: '20px', display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
    '& .sound': { justifySelf: 'start', marginLeft: -10 },
    '& .open': { height: 44, width: 44 },
  },
  '[data-full-span] &[data-kind]:not([data-kind=word])': {
    '& .text': { display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
    '& .translation': { display: 'block', WebkitLineClamp: 'unset', overflow: 'visible' },
  },

  '& .open.open': { width: 44, height: 44, padding: 0, '& .MuiButton-startIcon': { margin: 0 } },
  '@container favorite (min-width: 760px)': {
    '&[data-origin=quote][data-kind=word]': {
      gridTemplate: '"lemma meaning origin sound open" auto / 20% 24% minmax(0,1fr) 44px auto',
      '& .origin': { gridArea: 'origin' },
      '&:not(:has(.meaning))': { gridTemplate: '"lemma origin sound open" auto / 20% minmax(0,1fr) 44px auto' },
    },
  },
  '[data-dense] &': {
    minHeight: 54,
    paddingBlock: 5,
    '& .lemma': { gap: 0 },
    '& .word': { fontSize: typeSize.subtitleLarge, lineHeight: '23px' },
    '& .reading': { lineHeight: '16px' },
    '& .gloss, &:not([data-kind=word]) .translation': { lineHeight: '20px' },
    '&:not([data-kind=word]) .text': { fontSize: typeSize.bodySmall, lineHeight: 1.5 },
  },
}

/**
 * 手机一栏单词行：左侧朗读（44×44 热区、36px 反馈圆，距卡片左边 ≥4px），
 * 中间第一行粗体词头＋读音/音标，第二行词性/重音＋单行省略释义，
 * 原句摘要开启时第三行左对齐，右侧箭头进详情。双列保留紧凑两列排法。
 */
export const phoneWordLook: CSSObject = {
  display: 'grid',
  position: 'relative',
  width: '100%',
  background: 'none',
  border: 0,
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  overflowWrap: 'anywhere',
  gridTemplate: '"sound line1 open" auto "sound line2 open" auto ". excerpt open" auto / 37px minmax(0,1fr) 36px',
  '&[data-flags]': {
    gridTemplateColumns: '37px minmax(0,1fr) 80px',
    '& .row-actions': { transform: 'translateX(6px)' },
  },
  columnGap: 6,
  alignItems: 'center',
  padding: '11px 0',
  '&[aria-pressed]': {
    cursor: 'pointer',
    borderRadius: corner.row,
  },
  '& .main': { display: 'contents' },
  '& .lemma': { gridArea: 'line1', display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 8px', minWidth: 0 },
  '& .word': { order: 0, fontSize: typeSize.subtitleLarge, lineHeight: '25px', fontWeight: 650, color: role('on-surface') },
  '& .reading': { order: 1, fontSize: typeSize.captionSmall, lineHeight: '18px', color: quiet, ...ellipsis, maxWidth: '100%' },
  '& .meaning': { gridArea: 'line2', display: 'flex', alignItems: 'center', flexWrap: 'nowrap', gap: 6, minWidth: 0, marginTop: 3, color: quiet },
  '& .meaning:empty': hidden,
  '& .gloss': { flex: '1 1 0', minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '21px', ...ellipsis },
  '& .origin': { gridArea: 'excerpt', minWidth: 0, marginTop: 3, fontSize: typeSize.captionSmall, lineHeight: '19px', color: quiet },
  '& .context': { display: 'block', ...ellipsis },
  '& mark': { color: role('primary'), fontWeight: 600, background: `linear-gradient(transparent 74%,${role('primary-container')} 74%)` },
  '& .sound': { gridArea: 'sound', alignSelf: 'center', justifySelf: 'start', transform: 'translateX(-8px)' },
  '& .sound button': {
    width: 44,
    height: 44,
    padding: 4,
    borderRadius: '50%',
    backgroundClip: 'content-box',
    '--icon-fg': role('primary'),
    '&::after': { inset: 0 },
  },
  '& .open': { gridArea: 'open', alignSelf: 'center', justifySelf: 'end', minWidth: 44, width: 44, height: 44, padding: 0, color: quiet, transform: 'translateX(6px)', '& svg': { width: 18 } },
  '& .check': { alignSelf: 'center' },
  '& .flag': { color: role('error'), fontSize: typeSize.captionSmall, marginRight: 4 },
  '[data-dense] &': {
    padding: '6px 0',
    '& .word': { fontSize: typeSize.bodyLarge, lineHeight: '22px' },
    '& .reading': { lineHeight: '16px' },
    '& .meaning': { marginTop: 1 },
    '& .gloss': { fontSize: typeSize.caption, lineHeight: '19px' },
    '& .origin': { marginTop: 2, lineHeight: '18px' },
  },
  '[data-columns="2"] &': {
    gridTemplate: '"lemma sound" auto "meaning open" auto "excerpt excerpt" auto / minmax(0,1fr) 44px',
    columnGap: 0,
    rowGap: 0,
    alignContent: 'start',
    alignItems: 'end',
    padding: '10px 0',
    '& .main': { display: 'contents' },
    '& .lemma': { gridArea: 'lemma', display: 'grid', gap: 0, minWidth: 0, minHeight: 44, alignContent: 'end' },
    '& .word': { order: 1, fontSize: typeSize.titleMedium, lineHeight: '26px', fontWeight: 700 },
    '& .reading': { order: 0, fontSize: typeSize.labelSmall, lineHeight: '17px' },
    '& .meaning': { gridArea: 'meaning', flexDirection: 'column', alignItems: 'start', gap: 3, margin: 0, padding: '6px 0 0', alignSelf: 'start' },
    '& .gloss': { flex: 'none', fontSize: typeSize.bodySmall, lineHeight: '22px', maxWidth: '100%', whiteSpace: 'normal', ...lineClamp(2) },
    '& .sound': { gridArea: 'sound', justifySelf: 'end', transform: 'translateX(6px)' },
    '& .sound button': { padding: 0, '--icon-fg': quiet },
    '& .open': { gridArea: 'open', alignSelf: 'start', transform: 'translateX(6px)' },
    '&:not(:has(.meaning, .origin)) .lemma': { gridRow: '1 / 3', alignSelf: 'center' },
    '& .origin': { gridArea: 'excerpt', fontSize: typeSize.captionSmall, marginTop: 4 },
  },
  '[data-columns="2"] &[data-flags]': {
    // 朗读仍在词头右边，详情与旗子共享释义这一行，触区各 44px。
    gridTemplate: '"lemma lemma sound" auto "meaning open open" auto "excerpt excerpt excerpt" auto / minmax(0,1fr) 38px 44px',
    '& .row-actions': { alignSelf: 'start' },
    '& .lemma': { gridRow: '1' },
    '& .meaning [data-tinted]': {
      flexWrap: 'wrap',
      '@container favorite (max-width: 150px)': {
        paddingInline: 3,
        fontSize: typeSize.labelSmall,
        '& > span + span[aria-hidden]': { marginLeft: 3, paddingLeft: 3 },
      },
    },
  },
  '[data-columns="2"][data-dense] &': { padding: '2px 0' },
}
