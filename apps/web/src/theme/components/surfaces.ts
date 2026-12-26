import type { Components, Theme } from '@mui/material/styles'
import { ellipsis, hideScrollbar } from '../mixins.ts'
import { role } from '../roles.ts'
import { elevation, motion, PHONE_TABS_HEIGHT, radius, SAFE_BOTTOM, scrim } from '../tokens.ts'

export const surfaces: Components<Theme> = {
  MuiPaper: {
    defaultProps: { elevation: 0 },
    styleOverrides: { root: { backgroundImage: 'none', backgroundColor: role('paper'), color: role('on-surface') } },
  },
  MuiBackdrop: {
    styleOverrides: { root: { backgroundColor: scrim, variants: [{ props: { invisible: true }, style: { backgroundColor: 'transparent' } }] } },
  },
  MuiDialog: {
    styleOverrides: {
      paper: ({ theme }) => ({
        margin: 16,
        width: 'min(560px, calc(100vw - 32px))',
        maxWidth: 'none',
        maxHeight: 'calc(100dvh - 32px)',
        borderRadius: radius.outer,
        backgroundColor: role('surface-container-low'),
        boxShadow: elevation.float,
        animation: `enter .3s ${motion.ease}`,
        variants: [
          { props: { size: 'small' }, style: { width: 'min(460px, calc(100vw - 32px))' } },
          { props: { size: 'form' }, style: { width: 'min(600px, calc(100vw - 32px))' } },
          { props: { size: 'wide' }, style: { [theme.breakpoints.up(800)]: { width: 760 } } },
          // 分类的弹窗：换一类时大小不变；窄的时候占满屏幕。
          // 分类和内容各滚各的，外框不滚。不然内容从下面滑进来时，外框会闪一下滚动条
          {
            props: { size: 'panes' },
            style: {
              overflow: 'hidden',
              // 桌面按宽度定高，竖屏平板给分类留足高度，矮窗口上下各留 24px。
              width: 'min(clamp(960px, 72vw, 1080px), calc(100vw - 48px))',
              aspectRatio: '3 / 2',
              minHeight: 'min(640px, calc(100dvh - 48px))',
              maxHeight: 'calc(100dvh - 48px)',
              [theme.breakpoints.down(720)]: { width: '100%', height: '100%', aspectRatio: 'auto', minHeight: 0, maxHeight: 'none', margin: 0, borderRadius: 0 },
            },
          },
        ],
      }),
    },
  },
  MuiDialogTitle: { styleOverrides: { root: { fontSize: 24, lineHeight: '32px', fontWeight: 500, padding: '28px 28px 0' } } },
  // 装不下要滚的时候，上下两边慢慢变淡，不把一行字切成两半
  MuiDialogContent: { styleOverrides: { root: { padding: '8px 28px 16px', scrollbarWidth: 'thin', mask: 'linear-gradient(transparent,#000 8px calc(100% - 16px),transparent)' } } },
  // 保存按钮一直看得见
  MuiDialogActions: { styleOverrides: { root: { flexWrap: 'wrap', gap: 8, padding: '8px 28px 24px' }, spacing: { '& > :not(style) ~ :not(style)': { marginLeft: 0 } } } },
  MuiMenu: {
    styleOverrides: {
      paper: { minWidth: 208, maxHeight: 'calc(100dvh - 20px)', borderRadius: radius.field, padding: 6, boxShadow: elevation.float, ...hideScrollbar },
      list: { padding: 0 },
    },
  },
  MuiMenuItem: {
    styleOverrides: {
      root: {
        '&&': { minHeight: 44 },
        gap: 12,
        padding: '0 16px 0 10px',
        borderRadius: 10,
        fontSize: 15,
        lineHeight: '20px',
        fontWeight: 500,
        '& > svg': { width: 20, height: 20, color: role('on-surface-variant') },
        '&:hover, &.Mui-focusVisible': { backgroundColor: 'transparent' },
        '&.Mui-focusVisible': { '--state': '8%', outline: 'none' },
        '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': { backgroundColor: role('secondary-container'), color: role('on-secondary-container') },
        '&[data-danger], &[data-danger] > svg': { color: role('error') },
      },
    },
  },
  MuiListSubheader: {
    styleOverrides: { root: ({ theme }) => ({ ...theme.typography.caption, padding: '10px 10px 4px', color: role('on-surface-variant'), backgroundColor: 'transparent', position: 'static' }) },
  },
  // 还没出来的字：一条条淡淡的底色。关掉动画时也要淡，所以 opacity 单独写一份
  MuiSkeleton: {
    styleOverrides: {
      root: { backgroundColor: 'currentColor', opacity: 0.12, borderRadius: 7, animation: 'bone 1.1s ease-in-out infinite alternate', '@keyframes bone': { from: { opacity: 0.16 }, to: { opacity: 0.07 } }, '&:nth-of-type(2)': { animationDelay: '.18s' }, '&:nth-of-type(3)': { animationDelay: '.36s' } },
    },
  },
  MuiDivider: { styleOverrides: { root: { borderColor: role('outline-variant') } } },
  MuiDrawer: {
    styleOverrides: {
      paper: ({ theme }) => ({
        inset: '12px 12px 12px auto',
        height: 'auto',
        width: 'min(560px, calc(100% - 24px))',
        borderRadius: radius.outer,
        backgroundColor: role('surface-container-low'),
        boxShadow: elevation.float,
        [theme.breakpoints.down('sm')]: { inset: '8dvh 0 0', width: '100%', maxHeight: 'none', borderRadius: `${radius.outer}px ${radius.outer}px 0 0` },
      }),
    },
  },
  MuiSnackbarContent: {
    styleOverrides: {
      root: {
        flexWrap: 'nowrap',
        // 有多少字就多宽
        '&&': { minWidth: 0, flexGrow: 0 },
        minHeight: 48,
        maxWidth: 'min(560px, calc(100vw - 32px))',
        padding: '0 20px',
        borderRadius: 14,
        fontSize: 15,
        lineHeight: '22px',
        fontWeight: 500,
        backgroundColor: role('inverse-surface'),
        color: role('inverse-on-surface'),
        boxShadow: elevation.float,
        '--text-fg': role('inverse-primary'),
      },
      message: { flex: '1 1 auto', minWidth: 0, padding: '12px 0', overflowWrap: 'anywhere' },
      action: { flex: 'none', margin: '0 -12px 0 0', paddingLeft: 6, '& > button': { whiteSpace: 'nowrap' } },
    },
  },
  MuiTooltip: {
    defaultProps: { enterDelay: 500, disableTouchListener: true },
    styleOverrides: {
      tooltip: ({ theme }) => ({ ...theme.typography.caption, padding: '6px 12px', borderRadius: radius.small, backgroundColor: role('inverse-surface'), color: role('inverse-on-surface') }),
    },
  },
  MuiAccordion: {
    defaultProps: { disableGutters: true },
    styleOverrides: { root: { borderRadius: `${radius.field}px !important`, backgroundColor: role('surface-container'), '&::before': { display: 'none' } } },
  },
  MuiAccordionSummary: {
    styleOverrides: { root: { minHeight: 52, padding: '0 14px 0 18px', borderRadius: radius.field, fontSize: 15, fontWeight: 500 }, content: { margin: 0, gap: 10, alignItems: 'center' }, expandIconWrapper: { color: 'inherit' } },
  },
  MuiAccordionDetails: { styleOverrides: { root: { padding: '0 14px 14px 18px' } } },
  MuiBottomNavigation: {
    styleOverrides: {
      root: {
        height: PHONE_TABS_HEIGHT,
        padding: `8px 12px ${SAFE_BOTTOM}`,
        backgroundColor: `color-mix(in srgb, ${role('surface')} 88%, transparent)`,
        backdropFilter: 'blur(20px)',
      },
    },
  },
  MuiBottomNavigationAction: {
    styleOverrides: {
      root: { flex: '1 1 0', minWidth: 0, maxWidth: 'none', padding: 0, gap: 2, justifyContent: 'flex-start', backgroundImage: 'none', color: role('on-surface-variant'), '&.Mui-selected': { color: role('on-surface'), paddingTop: 0 } },
      label: { ...ellipsis, maxWidth: '100%', fontSize: 13, lineHeight: '18px', fontWeight: 500, '&.Mui-selected': { fontSize: 13 } },
    },
  },
}
