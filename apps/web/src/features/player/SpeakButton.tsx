import { styled } from '@mui/material/styles'
import { type MouseEvent, type PointerEvent, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Clip } from '../../engine/playback.ts'
import { ids } from '../../testids.ts'
import { ActionMenu, Button, IconButton, useMenu } from '../../ui/index.ts'
import { canRedo, playClip, useIsMaking } from './player.ts'
import { useRedo } from './useRedo.ts'

/** 按住这么久算长按 */
const LONG = 500
// 长按时不要弹出系统自己的菜单，也不要选中旁边的字
const Hold = styled('span')({ display: 'contents', '& > button': { WebkitTouchCallout: 'none', userSelect: 'none', touchAction: 'manipulation' } })

interface SpeakButtonProps {
  testId: string
  clip: Clip
  /** 大的带文字，小的只有图标 */
  large?: boolean
}
/**
 * 念一个词或一句。念得不对时，在同一个地方点右键或长按，可以重新念。
 * iPad 的 Safari 长按时不一定会说是右键，所以自己计时。
 */
export function SpeakButton({ testId, clip, large }: SpeakButtonProps) {
  const { t } = useTranslation(['player', 'common'])
  const menu = useMenu()
  const redo = useRedo()
  const busy = useIsMaking(clip)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const ask = async (place: { x: number; y: number }) => {
    if (await canRedo(clip)) menu.openAt(place)
  }
  const label = t('common:action.speak')
  const shared = { testId, busy, onClick: () => (held.current ? undefined : playClip(clip)) }
  return (
    <Hold
      onContextMenu={(e: MouseEvent) => {
        e.preventDefault()
        if (!held.current) void ask({ x: e.clientX, y: e.clientY })
      }}
      onPointerDown={(e: PointerEvent) => {
        held.current = false
        clearTimeout(timer.current)
        if (e.pointerType === 'mouse') return
        const place = { x: e.clientX, y: e.clientY }
        timer.current = setTimeout(() => {
          held.current = true
          void ask(place)
        }, LONG)
      }}
      onPointerUp={() => clearTimeout(timer.current)}
      onPointerCancel={() => clearTimeout(timer.current)}
      onPointerLeave={() => clearTimeout(timer.current)}
    >
      {large ? (
        <Button {...shared} variant="tonal" size="large" icon="speak">
          {label}
        </Button>
      ) : (
        <IconButton {...shared} size="medium" icon="speak" label={label} />
      )}
      <ActionMenu control={menu} label={label} groups={[[{ testId: ids.player.redo, icon: 'loop', label: t('speech.redo'), onSelect: () => redo(clip) }]]} />
    </Hold>
  )
}
