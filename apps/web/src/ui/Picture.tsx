import MuiDialog from '@mui/material/Dialog'
import { styled } from '@mui/material/styles'
import { type PointerEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../testids.ts'
import { IconButton } from './buttons.tsx'
import { useBackLayer } from './useBackLayer.ts'

const Root = styled(MuiDialog)({
  '& .MuiDialog-paper': { background: 'none', boxShadow: 'none', borderRadius: 0, margin: 0, padding: 0, width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', overflow: 'hidden', animation: 'arrive .2s' },
  '& .MuiBackdrop-root': { background: '#000d' },
  '& .fit': { minWidth: '100%', minHeight: '100%', display: 'grid', placeItems: 'center', overflow: 'hidden', touchAction: 'none', userSelect: 'none', overscrollBehavior: 'contain' },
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
type Point = { x: number; y: number }
const initial = { x: 0, y: 0, scale: 1 }
function gesture(points: Map<number, Point>) {
  const [a, b] = [...points.values()]
  if (!a || !b) return { ...(a ?? initial), distance: 0 }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
}

function Viewer({ src, alt, onClose }: Pick<PictureDialogProps, 'src' | 'alt' | 'onClose'>) {
  const { t } = useTranslation('reader')
  const image = useRef<HTMLImageElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const moved = useRef(false)
  const start = useRef({ x: 0, y: 0 })
  const [view, setView] = useState(initial)
  function adjust(factor: number, from: Point, to = from) {
    const img = image.current
    const frame = img?.parentElement
    if (!img || !frame) return
    const bounds = frame.getBoundingClientRect()
    const w = img.offsetWidth,
      h = img.offsetHeight
    setView((old) => {
      const scale = Math.min(8, Math.max(1, old.scale * factor))
      if (scale === 1) return initial
      const axis = (key: 'x' | 'y', size: number, space: number) => {
        const max = Math.max(0, (size * scale - space) / 2)
        const center = bounds[key] + space / 2
        const next = to[key] - center - ((from[key] - center - old[key]) * scale) / old.scale
        return Math.max(-max, Math.min(max, next))
      }
      return { scale, x: axis('x', w, bounds.width), y: axis('y', h, bounds.height) }
    })
  }
  function move(e: PointerEvent) {
    const points = pointers.current
    if (!points.has(e.pointerId)) return
    const before = gesture(points)
    if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 5) moved.current = true
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const after = gesture(points)
    adjust(before.distance ? after.distance / before.distance : 1, before, after)
  }
  const zoomed = view.scale > 1
  return (
    <>
      <IconButton testId={ids.reader.pictureZoom} style={{ right: 64 }} icon={zoomed ? 'minus' : 'plus'} label={t(zoomed ? 'zoomOut' : 'zoomIn')} onClick={() => setView(zoomed ? initial : { ...initial, scale: 2 })} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 键盘可用缩放和关闭按钮 */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 同上 */}
      <div
        className="fit"
        data-scale={view.scale}
        onPointerDown={(e) => {
          const points = pointers.current
          if (points.size >= 2) return
          moved.current = points.size > 0
          start.current = { x: e.clientX, y: e.clientY }
          points.set(e.pointerId, start.current)
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={move}
        onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
        onWheel={(e) => {
          e.stopPropagation()
          adjust(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY })
        }}
        onClick={(e) => {
          if (moved.current) return
          const rect = image.current?.getBoundingClientRect()
          if (!rect || e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose()
          else adjust(zoomed ? 0 : 2, { x: e.clientX, y: e.clientY })
        }}
      >
        <img
          onLoad={(e) => {
            const img = e.currentTarget
            if (img.naturalHeight) img.style.width = `min(100vw, ${(100 * img.naturalWidth) / img.naturalHeight}dvh)`
          }}
          ref={image}
          draggable={false}
          src={src}
          alt={alt}
          style={{ cursor: zoomed ? 'grab' : 'zoom-in', transform: `translate(${view.x}px,${view.y}px) scale(${view.scale})` }}
        />
      </div>
    </>
  )
}
export function PictureDialog({ testId, closeId, closeLabel, open, src, alt, onClose }: PictureDialogProps) {
  useBackLayer(open, onClose)
  return (
    <Root onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} open={open} onClose={onClose} fullScreen aria-label={alt} data-testid={testId}>
      <IconButton testId={closeId} size="medium" icon="close" label={closeLabel} onClick={onClose} />
      {open && <Viewer src={src} alt={alt} onClose={onClose} />}
    </Root>
  )
}
