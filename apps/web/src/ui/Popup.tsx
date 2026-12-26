import Popover from '@mui/material/Popover'
import type { ReactNode } from 'react'
import { elevation, radius } from '../theme/index.ts'
import type { MenuControl } from './Menu.tsx'
import { useBackLayer } from './useBackLayer.ts'

/** 从按钮下面打开的一小块，里面是能反复调的几样。改了不关，点外面、按返回或 Esc 才关 */
export function Popup({ control, testId, label, align = 'right', width = 296, children }: { control: MenuControl; testId: string; label: string /** 和按钮的哪一边对齐 */; align?: 'left' | 'right'; width?: number; children: ReactNode }) {
  useBackLayer(control.place !== null, control.close)
  const el = control.place && 'el' in control.place ? control.place.el : null
  return (
    <Popover
      open={control.place !== null}
      onClose={control.close}
      anchorEl={el}
      anchorOrigin={{ vertical: 'bottom', horizontal: align }}
      transformOrigin={{ vertical: 'top', horizontal: align }}
      transitionDuration={150}
      sx={{ zIndex: (theme) => theme.zIndex.snackbar + 1 }}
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
