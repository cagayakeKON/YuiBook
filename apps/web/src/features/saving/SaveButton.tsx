import { styled } from '@mui/material/styles'
import { useRef } from 'react'
import type { FavoriteDraft } from '../../data/index.ts'
import { motion } from '../../theme/index.ts'
import { IconButton, type IconButtonProps } from '../../ui/index.ts'
import { useIsSaved, useToggleSaved } from './useSave.ts'

const Root = styled(IconButton)({
  '@keyframes stamp': { '0%': { transform: 'scale(.5)' }, '45%': { transform: 'scale(1.3)' } },
  '&[data-fresh][aria-pressed=true] > svg': { animation: `stamp .38s ${motion.ease}` },
})
/** 书签：收藏过的是实心的 */
export function SaveButton({ draft, ...rest }: { draft: FavoriteDraft } & Omit<IconButtonProps, 'icon' | 'pressed' | 'onClick'>) {
  const saved = useIsSaved(draft.id)
  const toggle = useToggleSaved()
  // 只有刚点的才跳一下，打开画面时不动
  const fresh = useRef(false)
  return (
    <Root
      {...rest}
      icon="bookmark"
      pressed={saved}
      data-id={draft.id}
      data-fresh={fresh.current ? '' : undefined}
      onClick={() => {
        fresh.current = true
        toggle(draft)
      }}
    />
  )
}
