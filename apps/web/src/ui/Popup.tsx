import Drawer from '@mui/material/Drawer'
import Popover from '@mui/material/Popover'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type ReactNode, useEffect, useState } from 'react'
import { elevation, grip, motion, radius, role, SAFE_BOTTOM } from '../theme/index.ts'
import type { MenuControl } from './Menu.tsx'
import { useBackLayer } from './useBackLayer.ts'
import { usePopupColors } from './usePageColors.ts'
import { useSheetDrag } from './useSheetDrag.ts'

/** 从按钮下面打开的一小块，里面是能反复调的几样。phoneSheet 在手机上从屏幕下沿滑上来，按住没有按钮的地方能拉下去。 */
export function Popup({
  control,
  testId,
  label,
  align = 'right',
  width = 296,
  phoneSheet = false,
  onExited,
  children,
}: {
  control: MenuControl
  testId: string
  label: string
  /** 和按钮的哪一边对齐 */
  align?: 'left' | 'right'
  width?: number
  /** content 只占内容所需的高度，长列表在抽屉里滚动。 */
  phoneSheet?: boolean | 'content'
  onExited?: () => void
  children: ReactNode
}) {
  const colors = usePopupColors()
  const open = control.place !== null
  useBackLayer(open, control.close)
  const drag = useSheetDrag(control.close, 'sheet')
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const [viewHeight, setViewHeight] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 760))
  useEffect(() => {
    if (!open || !phoneSheet || !phone) return
    const fit = () => setViewHeight(window.visualViewport?.height ?? window.innerHeight)
    fit()
    window.addEventListener('resize', fit)
    window.visualViewport?.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('resize', fit)
      window.visualViewport?.removeEventListener('resize', fit)
    }
  }, [open, phoneSheet, phone])

  if (phoneSheet && phone) {
    return (
      <Drawer
        style={colors}
        anchor="bottom"
        open={open}
        onClose={control.close}
        transitionDuration={{ enter: 350, exit: 220 }}
        ModalProps={{ keepMounted: false }}
        slotProps={{
          transition: {
            easing: { enter: motion.arrive, exit: motion.leave },
            ...(onExited && { onExited }),
          },
          backdrop: {
            sx: {
              transitionDuration: open ? '255ms !important' : '200ms !important',
            },
          },
          paper: {
            role: 'dialog',
            'aria-label': label,
            'data-testid': testId,
            ...drag,
            sx: {
              // 里面自己会滚的那一块不受影响
              touchAction: 'none',
              '&::before': grip,
              inset: 'auto 0 0 0',
              width: '100%',
              maxWidth: '100%',
              maxHeight: `${Math.max(240, Math.round(viewHeight * 0.88))}px`,
              ...(phoneSheet === 'content' && { '&&': { inset: 'auto 0 0', height: 'auto', maxHeight: `${Math.round(viewHeight * 0.88)}px` } }),
              '--popup-height': `${Math.max(200, Math.round(viewHeight * 0.88) - 24)}px`,
              borderRadius: '25px 25px 0 0',
              backgroundColor: role('paper'),
              color: role('on-surface'),
              boxShadow: elevation.float,
              padding: `0 18px calc(12px + ${SAFE_BOTTOM})`,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            },
          } as object,
        }}
        sx={(theme) => ({ zIndex: theme.zIndex.snackbar + 1 })}
      >
        {children}
      </Drawer>
    )
  }

  const el = control.place && 'el' in control.place ? control.place.el : null
  return (
    <Popover
      style={colors}
      open={open}
      onClose={control.close}
      anchorEl={el}
      anchorOrigin={{ vertical: 'bottom', horizontal: align }}
      transformOrigin={{ vertical: 'top', horizontal: align }}
      transitionDuration={150}
      slotProps={{
        transition: { onExited },
        paper: {
          role: 'dialog',
          'aria-label': label,
          'data-testid': testId,
          sx: { mt: 0.5, p: '16px 20px 20px', width, maxWidth: 'calc(100vw - 24px)', borderRadius: radius.field, boxShadow: elevation.float },
        } as object,
      }}
      sx={(theme) => ({ zIndex: theme.zIndex.snackbar + 1 })}
    >
      {children}
    </Popover>
  )
}
