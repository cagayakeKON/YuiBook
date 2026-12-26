import { type CSSObject, styled } from '@mui/material/styles'
import { corner, elevation, ellipsis, fadeBelow, hideScrollbar, hitArea, motion, PHONE_TABS_HEIGHT, role, typeSize, visuallyHidden, wellColor } from '../../../theme/index.ts'
import { Pressable } from '../../../ui/index.ts'

export const PhoneRoot = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  height: `calc(100% - ${PHONE_TABS_HEIGHT} - var(--bar-space, 0px))`,
  minHeight: 0,
  background: role('surface'),
  color: role('on-surface'),
  containerType: 'inline-size',
})

export const HiddenPageTitle = styled('h1')(visuallyHidden)

export const PhoneHeader = styled('header')({
  position: 'relative',
  zIndex: 1,
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: 'calc(12px + env(safe-area-inset-top, 0px)) 19px 4px',
  minHeight: 'calc(58px + env(safe-area-inset-top, 0px))',
  '&::after': { ...fadeBelow(role('surface')), height: 6 },
  '&[data-sub]': {
    padding: 'calc(6px + env(safe-area-inset-top, 0px)) 12px 2px 4px',
    gap: 3,
    minHeight: 'calc(54px + env(safe-area-inset-top, 0px))',
  },
})

export const HomeTitle = styled('h1')({
  flex: 1,
  fontSize: typeSize.pageTitle,
  lineHeight: '36px',
  fontWeight: 650,
  letterSpacing: '.01em',
  ...ellipsis,
})

export const SubTitle = styled('h2')({
  flex: 1,
  fontSize: typeSize.titleSmall,
  lineHeight: '28px',
  fontWeight: 600,
  ...ellipsis,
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
  padding: '8px 16px 24px',
  container: 'pane / inline-size',
  ...hideScrollbar,
  '&[data-toast]': {
    paddingBottom: 108,
    scrollPaddingBottom: 108,
  },
  '@media (max-width: 362px)': {
    paddingInline: 12,
  },
  '@media (prefers-reduced-motion: no-preference)': {
    '&[data-enter]': {
      animation: `phone-settings-in .18s ${motion.ease}`,
    },
  },
  '@keyframes phone-settings-in': {
    from: { opacity: 0.4, transform: 'translateX(5px)' },
    to: { opacity: 1, transform: 'none' },
  },
})

export const GroupSection = styled('section')({
  marginTop: 16,
  '&:first-of-type': { marginTop: 0 },
})

const groupLabelStyle: CSSObject = {
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  fontWeight: 600,
  letterSpacing: '.015em',
  color: role('primary'),
  padding: '0 0 7px 5px',
}
export const GroupLabel = styled('h2')(groupLabelStyle)
export const SubGroupLabel = styled('h3')(groupLabelStyle)

export const GroupBody = styled('div')({
  overflow: 'hidden',
  background: role('paper'),
  borderRadius: corner.compactPanel,
})

const insetRule = `color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`

const rowBase: CSSObject = {
  display: 'flex',
  alignItems: 'center',
  position: 'relative',
  width: '100%',
  margin: 0,
  gap: 12,
  padding: '10px 15px',
  minHeight: 52,
  borderRadius: 0,
  '& > .row-icon': {
    color: role('primary'),
    flex: 'none',
    display: 'grid',
    placeItems: 'center',
  },
  '&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -2,
  },
  '@media (max-width: 362px)': {
    gap: 9,
    paddingInline: 12,
  },
}

const dividerBefore: CSSObject = {
  '&::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 48,
    right: 14,
    height: 1,
    background: insetRule,
  },
  '@media (max-width: 362px)': {
    '&::before': { left: 42, right: 12 },
  },
}

export const RowStatic = styled('div')({
  ...rowBase,
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  rowGap: 8,
  '& + [data-row]': dividerBefore,
})

export const RowButton = styled(Pressable)({
  '&&': {
    ...rowBase,
    textAlign: 'left',
  },
  '[data-row] + &, [data-inline] + &': dividerBefore,
  '&[aria-expanded=true] .row-title': {
    color: role('primary'),
  },
})

export const RowName = styled('span')({
  display: 'block',
  minWidth: 0,
  flex: '1 1 110px',
  fontSize: typeSize.bodySmall,
  fontWeight: 500,
  lineHeight: '21px',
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

export const RowTail = styled('span')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 5,
  color: role('on-surface-variant'),
  fontSize: typeSize.captionSmall,
  lineHeight: '19px',
  minWidth: 0,
  maxWidth: '52%',
  textAlign: 'right',
  flexShrink: 1,
  '& > span': {
    overflowWrap: 'anywhere',
  },
  '&[data-bad]': {
    color: role('error'),
    fontWeight: 500,
  },
  '&[data-accent]': {
    color: role('primary'),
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

export const InlinePickerBox = styled('div')({
  padding: '2px 14px 13px',
  '@media (max-width: 362px)': {
    paddingInline: 12,
  },
  '@media (prefers-reduced-motion: no-preference)': {
    animation: 'phone-soft-in .16s ease-out',
  },
  '@keyframes phone-soft-in': {
    from: { opacity: 0.35 },
    to: { opacity: 1 },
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

export const InlineNote = styled('p')({
  display: 'block',
  color: role('on-surface-variant'),
  fontSize: typeSize.labelSmall,
  lineHeight: '18px',
  margin: '8px 4px 0',
  textWrap: 'pretty',
})

/* ---------- AI settings expandable purpose cards ---------- */
export const AiCard = styled('div')({
  overflow: 'hidden',
  background: role('paper'),
  borderRadius: corner.compactPanel,
  marginBottom: 14,
})

export const AiHeaderRow = styled(Pressable)({
  '&&': {
    ...rowBase,
    minHeight: 64,
    paddingBlock: 12,
    textAlign: 'left',
  },
  '&[aria-expanded=true] .row-title': {
    color: role('primary'),
    fontWeight: 600,
  },
  '&[aria-expanded=true] .row-chevron': {
    color: role('primary'),
  },
})

export const AiInnerBox = styled('div')({
  margin: '0 11px 11px',
  borderRadius: corner.compactControl,
  padding: '2px 4px',
  background: `light-dark(color-mix(in srgb, ${role('surface')} 82%, ${role('paper')}), color-mix(in srgb, ${role('surface')} 54%, ${role('paper')}))`,
  border: `1px solid light-dark(transparent, color-mix(in srgb, ${role('outline-variant')} 28%, transparent))`,
  '@media (prefers-reduced-motion: no-preference)': {
    animation: 'phone-soft-in .16s ease-out',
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
    padding: '9px 10px',
    borderRadius: corner.chip,
    textAlign: 'left',
  },
  '& + &::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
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
  padding: '8px 6px 7px',
})

export const AiDeviceHint = styled('p')({
  padding: '10px 10px 14px',
  fontSize: typeSize.caption,
  lineHeight: '21px',
  color: role('on-surface-variant'),
  textWrap: 'pretty',
})

/* ---------- Saved data sync-impact banner ---------- */
export const SyncImpactNote = styled('p')({
  marginBottom: 14,
  padding: '12px 14px',
  borderRadius: corner.control,
  background: `light-dark(color-mix(in srgb, ${role('primary-container')} 55%, ${role('paper')}), ${role('surface-container')})`,
  color: role('on-surface'),
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  textWrap: 'pretty',
})

export const SubpageBody = styled('div')({
  paddingTop: 6,
})
