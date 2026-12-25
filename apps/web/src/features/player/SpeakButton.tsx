import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { Clip } from '../../engine/playback.ts'
import { ids } from '../../testids.ts'
import { ActionMenu, Button, holdable, IconButton, type Point, useLongPress, useMenu } from '../../ui/index.ts'
import { canRedo, playClip, useIsMaking } from './player.ts'
import { useRedo } from './useRedo.ts'

const Hold = styled('span')({ display: 'contents', '& > button': holdable })

interface SpeakButtonProps {
  testId: string
  clip: Clip
  /** 大的带文字，小的只有图标 */
  large?: boolean
  /** 旁边写字，说清楚念的是什么。小的，和别的文字按钮排在一起 */
  text?: string
}
/**
 * 念一个词或一句。念得不对时，在同一个地方点右键或长按，可以重新念。
 */
export function SpeakButton({ testId, clip, large, text }: SpeakButtonProps) {
  const { t } = useTranslation(['player', 'common'])
  const menu = useMenu()
  const redo = useRedo()
  const busy = useIsMaking(clip)
  const hold = useLongPress()
  const ask = async (place: Point) => {
    if (await canRedo(clip)) menu.openAt(place)
  }
  const label = text ?? t('common:action.speak')
  const shared = { testId, 'data-id': clip.text, busy, onClick: () => playClip(clip) }
  return (
    <>
      <Hold {...hold((place) => void ask(place))}>
        {large ? (
          <Button {...shared} variant="tonal" size="large" icon="speak">
            {label}
          </Button>
        ) : text ? (
          <Button {...shared} icon="speak">
            {text}
          </Button>
        ) : (
          <IconButton {...shared} size="medium" icon="speak" label={label} />
        )}
      </Hold>
      <ActionMenu control={menu} label={label} groups={[[{ testId: ids.player.redo, icon: 'retry', label: t('speech.redo'), onSelect: () => redo(clip) }]]} />
    </>
  )
}
