import { styled } from '@mui/material/styles'
import { corner, elevation, ellipsis, hideScrollbar, hitArea, motion, PHONE_TABS_SPACE, phonePaper, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, typeSize, visuallyHidden, wellColor } from '../../../theme/index.ts'
import { Pressable } from '../../../ui/index.ts'
import { phoneHeading, rule } from '../parts.tsx'

export const PhoneRoot = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  height: `calc(100% - ${PHONE_TABS_SPACE} - var(--bar-space, 0px))`,
  minHeight: 0,
  paddingLeft: SAFE_LEFT,
  paddingRight: SAFE_RIGHT,
  '--inset': 'clamp(17px, 5.5vw, 24px)',
  ...phonePaper(252),
  color: role('on-surface'),
  containerType: 'inline-size',
})

export const HiddenPageTitle = styled('h1')(visuallyHidden)

export const PhoneHeader = styled('header')({
  backgroundColor: 'var(--phone-header, transparent)',
  position: 'relative',
  zIndex: 1,
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: `calc(6px + ${SAFE_TOP}) var(--inset) 1px`,
  minHeight: `calc(63px + ${SAFE_TOP})`,
  '&[data-sub]': {
    padding: `calc(6px + ${SAFE_TOP}) var(--inset) 2px calc(var(--inset) - 13px)`,
    gap: 2,
    minHeight: `calc(60px + ${SAFE_TOP})`,
  },
})

export const HomeTitle = styled('h1')({
  flex: 1,
  fontSize: typeSize.pageTitle,
  lineHeight: '36px',
  fontWeight: 700,
  letterSpacing: '.01em',
  ...ellipsis,
})

export const SubTitle = styled('h2')({
  flex: 1,
  fontSize: typeSize.title,
  lineHeight: '30px',
  fontWeight: 650,
  overflowWrap: 'anywhere',
})

export const HeaderBack = styled(Pressable)({
  '&&': {
    width: 46,
    height: 46,
    display: 'grid',
    placeItems: 'center',
    flex: 'none',
    borderRadius: corner.phoneButton,
    color: role('on-surface'),
  },
})

export const HeaderAction = styled(Pressable)({
  '&&': {
    marginLeft: 'auto',
    minHeight: 44,
    minWidth: 44,
    padding: '0 8px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: corner.row,
    color: role('primary'),
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
})

export const PhoneMain = styled('main')({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  outline: 'none',
  overscrollBehavior: 'contain',
  padding: '0 var(--inset) 12px',
  container: 'pane / inline-size',
  ...hideScrollbar,
  '&[data-settings-detail]': { paddingBlock: '10px 32px', overflowWrap: 'anywhere' },
  '&&[data-toast]': {
    paddingBottom: 108,
    scrollPaddingBottom: 108,
  },
  '@media (prefers-reduced-motion: no-preference)': {
    '&[data-settings-detail]': {
      animation: `phone-settings-in .18s ${motion.ease}`,
    },
  },
  '@keyframes phone-settings-in': {
    from: { opacity: 0.4, transform: 'translateX(5px)' },
    to: { opacity: 1, transform: 'none' },
  },
})

export const GroupLabel = styled('h2')({ ...phoneHeading, padding: '7px 0 0', minHeight: 34 })

export const GroupBody = styled('div')({
  overflow: 'hidden',
  background: role('paper'),
  borderRadius: corner.compactPanel,
})

const insetRule = `color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`

export const HomeGroup = styled('section')({
  // 十行分享标题、四个分组名和底部留白之外的空间。矮屏和大字号允许滚动。
  '--row-height': `clamp(50px, calc((100dvh - ${SAFE_TOP} - 63px - 4 * 34px - 12px - ${PHONE_TABS_SPACE} - var(--bar-space, 0px)) / 10), 56px)`,
})

export const HomeRow = styled(Pressable)({
  '&&': {
    display: 'flex',
    width: '100%',
    position: 'relative',
    alignItems: 'center',
    minHeight: 'var(--row-height, 54px)',
    paddingBlock: 7,
    gap: 13,
    fontSize: typeSize.body,
    lineHeight: '22px',
    fontWeight: 500,
    overflowWrap: 'anywhere',
    textAlign: 'left',
  },
  '& + &::before': { content: '""', position: 'absolute', inset: '0 0 auto 34px', height: 1, background: insetRule },
  '& > svg:first-of-type': { color: `color-mix(in srgb, ${role('on-surface')} 54%, ${role('primary')})` },
  '& > svg:last-of-type': { color: role('outline'), marginLeft: -7 },
  '& .content': { display: 'flex', alignItems: 'center', flexWrap: 'wrap', flex: 1, minWidth: 0, gap: '3px 9px' },
  '& .value': {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    marginLeft: 'auto',
    fontSize: typeSize.caption,
    lineHeight: '20px',
    fontWeight: 400,
    color: role('on-surface-variant'),
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
  },
  '& [data-bad]': { color: role('error'), fontWeight: 500 },
  '& [data-linked]::before': { content: '""', width: 6, height: 6, flex: 'none', background: role('chart-3'), borderRadius: '50%' },
  '&.Mui-focusVisible': { outline: `2px solid ${role('primary')}`, outlineOffset: -2 },
})

export const Swatches = styled('i')({
  display: 'block',
  width: 16,
  height: 16,
  borderRadius: '50%',
  flex: 'none',
  marginInline: 12,
  background: `color-mix(in srgb,${role('primary')} 58%,${role('paper')})`,
  boxShadow: `0 0 0 1.5px ${role('paper')}, -12px 0 ${role('primary')}, 12px 0 ${role('accent')}`,
})

export const RowName = styled('span')({
  display: 'block',
  minWidth: 0,
  flex: '1 1 110px',
  fontSize: typeSize.body,
  fontWeight: 500,
  lineHeight: '23px',
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  '& > small': {
    display: 'block',
    color: role('on-surface-variant'),
    fontSize: typeSize.captionSmall,
    fontWeight: 400,
    lineHeight: '19px',
    marginTop: 2,
    overflowWrap: 'anywhere',
  },
  '& > small[data-bad]': {
    color: role('error'),
    fontWeight: 500,
  },
})

export const SegGroup = styled('div')({
  display: 'inline-flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  background: wellColor,
  borderRadius: corner.pill,
  padding: 3,
  maxWidth: '100%',
  '&[data-full]': {
    display: 'flex',
    width: '100%',
  },
})

export const SegButton = styled(Pressable)({
  '&&': {
    position: 'relative',
    minWidth: 44,
    minHeight: 36,
    padding: '4px 10px',
    borderRadius: corner.compactPanel,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    fontSize: typeSize.captionSmall,
    lineHeight: '18px',
    fontWeight: 400,
    color: role('on-surface-variant'),
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
    ...hitArea(4, 0),
    '@media (max-width: 362px)': {
      paddingInline: 8,
    },
  },
  '[data-full] > &&': {
    flex: '1 1 0',
    paddingInline: 6,
  },
  '&&[aria-pressed=true]': {
    background: `light-dark(${role('paper')}, ${role('surface-container-highest')})`,
    color: role('on-surface'),
    fontWeight: 600,
    boxShadow: elevation.low,
  },
  '&&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -1,
  },
})

export const PhoneNote = styled('p')({
  display: 'block',
  color: role('on-surface-variant'),
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  margin: '9px 5px 0',
  textWrap: 'pretty',
})

/** 展开一个用途，只给可调整的选项铺底色。折叠时直接列出当前选择。 */
export const AiSection = styled('section')({
  '& + &': { borderTop: rule },
  '&:has([aria-expanded=true])': { paddingBottom: 14 },
})

export const AiHeaderRow = styled(HomeRow)({
  '&&': { minHeight: 60, paddingBlock: 13 },
  '&[aria-expanded=true] .row-title': { color: role('primary'), fontWeight: 600 },
  '&[aria-expanded=true] > svg': { color: role('primary') },
})

export const AiInnerBox = styled('div')({
  borderRadius: corner.control,
  padding: '2px 14px',
  background: `color-mix(in srgb, ${role('primary-container')} 25%, ${role('paper')})`,
  '@media (prefers-reduced-motion: no-preference)': {
    animation: 'phone-soft-in .16s ease-out',
  },
  '@keyframes phone-soft-in': {
    from: { opacity: 0.35 },
    to: { opacity: 1 },
  },
})

export const AiInnerRow = styled(Pressable)({
  '&&': {
    display: 'flex',
    alignItems: 'center',
    position: 'relative',
    width: '100%',
    gap: 8,
    minHeight: 50,
    padding: '11px 0',
    borderRadius: corner.chip,
    textAlign: 'left',
  },
  '& + &::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    background: insetRule,
  },
  '&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -2,
  },
})

export const AiInnerName = styled('span')({
  display: 'block',
  minWidth: 0,
  flex: '1 1 100px',
  fontSize: typeSize.caption,
  fontWeight: 500,
  lineHeight: '20px',
  color: role('on-surface'),
  overflowWrap: 'anywhere',
  '& > small': {
    display: 'block',
    color: role('on-surface-variant'),
    fontSize: typeSize.labelSmall,
    fontWeight: 400,
    lineHeight: '17px',
    marginTop: 2,
  },
  '& > small[data-bad]': {
    color: role('error'),
    fontWeight: 500,
  },
})

export const AiInnerTail = styled('span')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 4,
  minWidth: 0,
  maxWidth: '62%',
  fontSize: typeSize.captionSmall,
  lineHeight: '19px',
  fontWeight: 500,
  color: role('primary'),
  textAlign: 'right',
  '& > span': {
    overflowWrap: 'anywhere',
  },
  '&[data-muted]': {
    color: role('on-surface-variant'),
    fontWeight: 400,
  },
  '&[data-bad]': {
    color: role('error'),
    fontWeight: 500,
  },
})

export const AiVoiceSwitch = styled('div')({
  padding: '10px 0 3px',
})

export const AiDeviceHint = styled('p')({
  padding: '6px 0 11px',
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  textWrap: 'pretty',
  '&[data-provider]': { display: 'flex', alignItems: 'center', gap: 7, paddingTop: 0 },
  '&[data-provider]::before': { content: '""', flex: 'none', width: 6, height: 6, borderRadius: '50%', background: role('outline') },
  '& + button': { borderTop: rule, borderRadius: 0 },
})
