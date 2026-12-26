import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { Clip } from '../../engine/playback.ts'
import { ids } from '../../testids.ts'
import { ActionMenu, Button, holdable, IconButton, type Point, Sounding, useLongPress, useMenu } from '../../ui/index.ts'
import { canRedo, playClip, player, useIsMaking, useIsSounding } from './player.ts'
import { useRedo } from './useRedo.ts'

const Hold = styled('span')({ display: 'contents', '& > button': holdable })

interface SpeakButtonProps {
  testId: string
  clip: Clip
  /** 大的带文字，小的只有图标 */
  large?: boolean
  /** 旁边写字，说清楚念的是什么。小的，和别的文字按钮排在一起 */
  text?: string
  iconSize?: number
  /** 念的是旁边那句原文，不是这个词：用播放的三角，和念单词的喇叭分开 */
  sentence?: boolean
  className?: string
}
/**
 * 念一个词或一句。只有图标的那种，真的在出声时换成五条在动的短线，再点一下就停。
 * 念得不对时，在同一个地方点右键或长按，可以重新念。
 */
export function SpeakButton({ testId, clip, large, text, iconSize = 24, sentence = false, className }: SpeakButtonProps) {
  const { t } = useTranslation(['player', 'common'])
  const menu = useMenu()
  const redo = useRedo()
  const busy = useIsMaking(clip)
  const sounding = useIsSounding(clip)
  const hold = useLongPress()
  const ask = async (place: Point) => {
    if (await canRedo(clip)) menu.openAt(place)
  }
  const label = text ?? t('common:action.speak')
  const shared = { testId, className, 'data-id': clip.text, busy, onClick: () => playClip(clip) }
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
          <IconButton
            {...shared}
            size="medium"
            data-state={sounding ? 'sounding' : busy ? 'making' : undefined}
            label={sounding ? t('stopWord', { word: clip.text }) : t(sentence ? 'saySentence' : 'sayWord', { word: clip.text })}
            hint={sounding ? t('pause') : sentence ? t('common:action.listen') : label}
            iconSize={iconSize}
            {...(sounding ? { glyph: <Sounding size={iconSize} /> } : { icon: sentence ? 'play' : 'speak' })}
            onClick={() => (sounding || busy ? player.stop() : playClip(clip))}
          />
        )}
      </Hold>
      <ActionMenu control={menu} label={label} groups={[[{ testId: ids.player.redo, icon: 'retry', label: t('speech.redo'), onSelect: () => redo(clip) }]]} />
    </>
  )
}
