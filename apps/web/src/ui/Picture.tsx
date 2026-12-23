import MuiDialog from '@mui/material/Dialog'
import { styled } from '@mui/material/styles'
import { IconButton } from './buttons.tsx'
import { useBackLayer } from './useBackLayer.ts'

const Root = styled(MuiDialog)({
  '& .MuiDialog-paper': { background: 'none', boxShadow: 'none', borderRadius: 0, margin: 0, padding: 0, width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', overflow: 'auto' },
  '& .MuiBackdrop-root': { background: '#000d' },
  '& .fit': { minWidth: '100%', minHeight: '100%', display: 'grid', placeItems: 'center', cursor: 'zoom-out', touchAction: 'pinch-zoom pan-x pan-y' },
  '& img': { display: 'block', maxWidth: '100vw', maxHeight: '100dvh', objectFit: 'contain' },
  '& button': { position: 'fixed', zIndex: 1, top: 'max(12px,env(safe-area-inset-top))', right: 12, color: '#fff', '--icon-fg': '#fff', backgroundColor: '#0008' },
})
interface PictureDialogProps {
  testId: string
  closeId: string
  closeLabel: string
  open: boolean
  src: string
  alt: string
  onClose(): void
}
/** 一张图占满整个画面，可以用两指放大。点一下就关上 */
export function PictureDialog({ testId, closeId, closeLabel, open, src, alt, onClose }: PictureDialogProps) {
  useBackLayer(open, onClose)
  return (
    <Root open={open} onClose={onClose} fullScreen aria-label={alt} data-testid={testId} transitionDuration={{ enter: 0, exit: 120 }}>
      <IconButton testId={closeId} size="medium" icon="close" label={closeLabel} onClick={onClose} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 键盘用右上角的按钮和 Esc */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 同上 */}
      <div className="fit" onClick={onClose}>
        <img src={src} alt={alt} />
      </div>
    </Root>
  )
}
