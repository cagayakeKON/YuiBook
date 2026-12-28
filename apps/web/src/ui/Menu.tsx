import Divider from '@mui/material/Divider'
import ListSubheader from '@mui/material/ListSubheader'
import MuiMenu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import { styled } from '@mui/material/styles'
import Tooltip from '@mui/material/Tooltip'
import type { ReactElement } from 'react'
import { type MouseEvent, type ReactNode, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon.tsx'
import { useBackLayer } from './useBackLayer.ts'
import { usePopupColors } from './usePageColors.ts'

export function MenuHint({ children, placement, title }: { children: ReactElement; placement: 'left' | 'right'; title: ReactNode }) {
  return (
    <Tooltip describeChild disableTouchListener disableInteractive enterDelay={480} enterNextDelay={250} placement={placement} title={title}>
      {children}
    </Tooltip>
  )
}

export interface Action {
  testId: string
  /** 同一个 testId 有好几项时，区分是哪一项 */
  id?: string
  label: string
  icon?: IconName
  danger?: boolean
  /** 几项里选一个时，选着的是不是它 */
  checked?: boolean
  onSelect(): void
}
export type ActionGroups = (Action | false | null | undefined)[][]
type Place = { el: HTMLElement } | { x: number; y: number }
export interface MenuControl {
  place: Place | null
  /** 点按钮打开 */
  open(event: MouseEvent<HTMLElement>): void
  /** 右键或长按时，在手指的位置打开。和 useLongPress 一起用 */
  openAt(place: Place): void
  close(): void
}
export function useMenu(): MenuControl {
  const [place, setPlace] = useState<Place | null>(null)
  return {
    place,
    open: (event) => setPlace({ el: event.currentTarget }),
    openAt: setPlace,
    close: () => setPlace(null),
  }
}

const Blank = styled('i')({ width: 20, flex: 'none' })
const Line = styled(Divider)({ '&&': { margin: '6px 10px' } })

// 印记和下面的图标在同一条中线上，名字和操作的文字从同一条线开始
const HEADING = { display: 'flex', alignItems: 'center', gap: '8px', lineHeight: '20px', py: 1, maxWidth: 'min(300px,80vw)', overflowWrap: 'anywhere', '& > [aria-hidden]': { marginLeft: '-4px' } }

/** 一组操作。同一种样子，按钮、右键、长按都打开它 */
export function ActionMenu({ control, groups, label, heading }: { control: MenuControl; groups: ActionGroups; label: string; heading?: ReactNode }) {
  useBackLayer(control.place !== null, control.close)
  // 关掉时有一小段动画，这时内容不能变
  const last = useRef(groups)
  if (control.place) last.current = groups
  const shown = last.current.map((g) => g.filter((a) => !!a)).filter((g) => g.length)
  const at = useRef(control.place)
  if (control.place) at.current = control.place
  const where = at.current
  const point = where && 'x' in where
  return (
    <MuiMenu
      style={usePopupColors()}
      open={control.place !== null}
      onClose={control.close}
      // 上次操作的撤销提示可能还在，不能盖住新打开的菜单或截获点击。
      sx={{ zIndex: (theme) => theme.zIndex.snackbar + 1 }}
      transitionDuration={150}
      slotProps={{ list: { 'aria-label': label } }}
      {...(point
        ? { anchorReference: 'anchorPosition' as const, anchorPosition: { left: where.x, top: where.y } }
        : {
            anchorEl: where?.el ?? null,
            anchorOrigin: { vertical: 'bottom' as const, horizontal: 'right' as const },
            transformOrigin: { vertical: 'top' as const, horizontal: 'right' as const },
          })}
    >
      {heading && (
        <ListSubheader role="presentation" aria-hidden="true" disableSticky sx={HEADING}>
          {heading}
        </ListSubheader>
      )}
      {shown.flatMap((group, i) => [
        ...(i ? [<Line key={`line-${group[0]?.testId}`} />] : []),
        ...group.map((a) => (
          <MenuItem
            key={a.testId + a.label}
            data-testid={a.testId}
            data-id={a.id}
            {...(a.checked === undefined ? {} : { role: 'menuitemradio', 'aria-checked': a.checked })}
            data-danger={a.danger || undefined}
            onClick={() => {
              control.close()
              a.onSelect()
            }}
          >
            {a.icon || a.checked ? <Icon name={a.icon ?? 'check'} size={20} /> : <Blank />}
            {a.label}
          </MenuItem>
        )),
      ])}
    </MuiMenu>
  )
}
