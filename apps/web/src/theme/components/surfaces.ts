import type { Components, Theme } from '@mui/material/styles'
import { fadeAbove, hideScrollbar } from '../mixins.ts'
import { role } from '../roles.ts'
import { elevation, motion, PHONE_TABS_HEIGHT, radius, SAFE_BOTTOM, SAFE_TOP, scrim } from '../tokens.ts'

export const surfaces: Components<Theme> = {
  MuiPaper: {
    defaultProps: { elevation: 0 },
    styleOverrides: { root: { backgroundImage: 'none', backgroundColor: role('paper'), color: role('on-surface') } },
  },
  MuiBackdrop: {
    styleOverrides: { root: { backgroundColor: scrim, variants: [{ props: { invisible: true }, style: { backgroundColor: 'transparent' } }] } },
  },
  MuiDialog: {
    // 面板自己的进场写在下面的 paper 里。后面的灰和它一起深下来，不是一下全黑。
    // 退场由 ui/Dialog 的 Settle 做：先往下沉一点，最后才淡掉
    defaultProps: { transitionDuration: { enter: 0, exit: 140 }, slotProps: { backdrop: { transitionDuration: { enter: 200, exit: 160 } } } },
    styleOverrides: {
      paper: ({ theme }) => ({
        margin: 16,
        width: 'min(560px, calc(100vw - 32px))',
        maxWidth: 'none',
        maxHeight: 'calc(100dvh - 32px)',
        borderRadius: radius.outer,
        backgroundColor: role('surface-container-low'),
        boxShadow: elevation.float,
        animation: `settle .3s ${motion.ease}`,
        '[data-closing] > &': { transform: 'translateY(8px)', transition: `transform .14s ${motion.leave}` },
        variants: [
          // 占满屏幕的是往里走一层，不是盖上一张卡
          { props: { fullScreen: true }, style: { animation: `deeper .26s ${motion.ease}`, '[data-closing] > &': { transform: 'translateX(24px)' } } },
          { props: { size: 'small' }, style: { width: 'min(460px, calc(100vw - 32px))' } },
          {
            props: { size: 'form' },
            style: {
              width: 'min(600px, calc(100vw - 32px))',
              [theme.breakpoints.down('sm')]: {
                width: '100%',
                height: '100%',
                maxHeight: '100%',
                margin: 0,
                borderRadius: 0,
                display: 'flex',
                flexDirection: 'column',
                '& .MuiDialogTitle-root': {
                  flex: 'none',
                  fontSize: 20,
                  lineHeight: '28px',
                  padding: `calc(12px + ${SAFE_TOP}) 16px 8px`,
                },
                '& .MuiDialogContent-root': {
                  flex: '1 1 auto',
                  minHeight: 0,
                  padding: '6px 16px 16px',
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                },
                '& .MuiDialogActions-root': {
                  flex: 'none',
                  padding: `8px 16px calc(10px + ${SAFE_BOTTOM})`,
                  borderTop: `1px solid ${role('outline-variant')}`,
                  backgroundColor: role('surface-container-low'),
                },
                '@media (max-height: 360px)': {
                  '& .MuiDialogTitle-root': { padding: `calc(6px + ${SAFE_TOP}) 16px 4px`, fontSize: 18, lineHeight: '24px' },
                  '& .MuiDialogActions-root': { padding: `6px 16px calc(6px + ${SAFE_BOTTOM})` },
                },
              },
            },
          },
          {
            props: { size: 'card' },
            style: {
              width: 'min(414px, calc(100vw - 36px))',
              borderRadius: 27,
              backgroundColor: role('paper'),
              animation: `settle-card .24s ${motion.ease}`,
              '[data-closing] > &': { transform: 'scale(.97)' },
              [theme.breakpoints.down('sm')]: {
                width: 'min(414px, calc(100vw - 36px))',
                margin: 12,
                maxHeight: `calc(100% - 24px - ${SAFE_TOP} - ${SAFE_BOTTOM})`,
                borderRadius: 27,
                display: 'flex',
                flexDirection: 'column',
                '@media (max-width: 359.95px)': {
                  width: 'calc(100vw - 24px)',
                },
                '& .MuiDialogTitle-root': {
                  flex: 'none',
                  fontSize: 21,
                  lineHeight: '28px',
                  fontWeight: 600,
                  padding: '20px 20px 10px',
                },
                '& .MuiDialogContent-root': {
                  flex: '1 1 auto',
                  minHeight: 0,
                  padding: '2px 20px 12px',
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  mask: 'none',
                },
                // 这里不变淡，标题下面的空已经够了
                '& .MuiDialogTitle-root + .MuiDialogContent-root': { paddingTop: 0 },
                '& .MuiDialogActions-root': {
                  flex: 'none',
                  padding: '10px 20px 16px',
                  borderTop: `1px solid ${role('outline-variant')}`,
                  backgroundColor: role('paper'),
                },
                '@media (max-height: 420px)': {
                  margin: 8,
                  maxHeight: `calc(100% - 16px - ${SAFE_TOP} - ${SAFE_BOTTOM})`,
                  borderRadius: 23,
                  '& .MuiDialogTitle-root': { padding: '12px 16px 4px', fontSize: 18, lineHeight: '24px' },
                  '& .MuiDialogContent-root': { padding: '2px 16px 8px' },
                  '& .MuiDialogActions-root': { padding: '8px 16px 10px' },
                },
              },
            },
          },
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
  // MUI 会把标题下面的空去掉，变淡的那一截就压在第一样东西上，所以再写一遍
  MuiDialogContent: { styleOverrides: { root: { padding: '8px 28px 16px', '.MuiDialogTitle-root + &': { paddingTop: 8 }, scrollbarWidth: 'thin', mask: 'linear-gradient(transparent,#000 8px calc(100% - 16px),transparent)' } } },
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
        padding: `0 12px ${SAFE_BOTTOM}`,
        backgroundColor: role('paper'),
        '&::before': { content: '""', position: 'absolute', inset: '0 20px auto', height: 1, background: role('outline-variant'), opacity: 0.45 },
        // 内容滚到下面时慢慢变淡，一行字不会被导航切成两半
        '&::after': fadeAbove(role('paper')),
      },
    },
  },
  MuiBottomNavigationAction: {
    styleOverrides: {
      root: { flex: '1 1 0', minWidth: 0, maxWidth: 'none', height: '100%', padding: 0, gap: 0, justifyContent: 'center', alignItems: 'center', backgroundImage: 'none', color: role('on-surface-variant'), '&.Mui-selected': { color: role('on-surface'), paddingTop: 0 } },
      label: { display: 'none' },
    },
  },
}
