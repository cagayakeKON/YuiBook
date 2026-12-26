import Popover from '@mui/material/Popover'
import { type ReactNode, useEffect, useState } from 'react'
import { elevation, radius, SAFE_BOTTOM } from '../theme/index.ts'
import type { MenuControl } from './Menu.tsx'
import { useBackLayer } from './useBackLayer.ts'

/** 从按钮下面打开的一小块，里面是能反复调的几样。改了不关，点外面、按返回或 Esc 才关 */
export function Popup({ control, testId, label, align = 'right', width = 296, phoneSheet = false, children }: { control: MenuControl; testId: string; label: string /** 和按钮的哪一边对齐 */; align?: 'left' | 'right'; width?: number; phoneSheet?: boolean; children: ReactNode }) {
  useBackLayer(control.place !== null, control.close)
  const [view, setView] = useState({ height: window.innerHeight, bottom: 0 })
  const open = control.place !== null
  useEffect(() => {
    const screen = window.visualViewport
    if (!screen || !open || !phoneSheet) return
    const fit = () => setView({ height: screen.height, bottom: Math.max(0, window.innerHeight - screen.height - screen.offsetTop) })
    fit()
    screen.addEventListener('resize', fit)
    screen.addEventListener('scroll', fit)
    return () => {
      screen.removeEventListener('resize', fit)
      screen.removeEventListener('scroll', fit)
    }
  }, [open, phoneSheet])
  const el = control.place && 'el' in control.place ? control.place.el : null
  return (
    <Popover
      open={control.place !== null}
      onClose={control.close}
      anchorEl={el}
      anchorOrigin={{ vertical: 'bottom', horizontal: align }}
      transformOrigin={{ vertical: 'top', horizontal: align }}
      transitionDuration={150}
      sx={(theme) => ({
        zIndex: theme.zIndex.snackbar + 1,
        ...(phoneSheet && {
          [theme.breakpoints.down('sm')]: {
            '& .MuiPopover-paper': {
              top: 'auto !important',
              left: '0 !important',
              bottom: view.bottom,
              margin: 0,
              maxWidth: '100%',
              width: '100%',
              maxHeight: view.height,
              '--popup-height': `${Math.max(0, view.height - 40)}px`,
              borderRadius: `${radius.outer}px ${radius.outer}px 0 0`,
              paddingBottom: `calc(20px + ${SAFE_BOTTOM})`,
              transformOrigin: 'bottom center !important',
            },
          },
        }),
      })}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-label': label,
          'data-testid': testId,
          sx: { mt: 0.5, p: '16px 20px 20px', width, maxWidth: 'calc(100vw - 24px)', borderRadius: radius.field, boxShadow: elevation.float },
        } as object,
      }}
    >
      {children}
    </Popover>
  )
}
