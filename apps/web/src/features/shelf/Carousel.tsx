import { styled } from '@mui/material/styles'
import { type CSSProperties, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, setSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Cover, holdable, Pressable, useLongPress } from '../../ui/index.ts'
import { bookActions } from './actions.ts'

export const Jacket = styled(Cover)({
  aspectRatio: '0.704',
  borderRadius: '3px 5px 5px 3px',
  backgroundPosition: '75% 50%',
  boxShadow: '0 3px 7px #20162e24,0 1px 2px #20162e26',
  '&&[data-title=bottom] > b, &&[data-title=vertical] > b': {
    writingMode: 'vertical-rl',
    top: '8%',
    bottom: 'auto',
    right: 'auto',
    left: '12%',
    maxHeight: '76%',
    maxWidth: '76%',
    fontSize: 'max(7cqw,min(17cqw,calc(98cqw/var(--len))))',
    lineHeight: 1.14,
    letterSpacing: '.04em',
    whiteSpace: 'normal',
  },
  '&&[data-title=level] > b': { top: '8%', right: '5%', fontSize: 'min(12cqw,calc(364cqw/var(--len)))', lineHeight: 1.12, overflowWrap: 'anywhere', maxHeight: '70%' },
  '&& > i, &&[data-title=level] > i, &&[data-title=bottom] > i': { left: 'auto', top: 'auto', bottom: '7%', right: '9%', fontSize: '7cqw', letterSpacing: '.05em' },
  '& > img': { pointerEvents: 'none' },
})
const Stage = styled('div')({
  ...holdable,
  position: 'relative',
  flex: '1 0 116px',
  containerType: 'size',
  touchAction: 'pan-y pinch-zoom',
  overflow: 'clip visible',
  animation: 'rise .5s cubic-bezier(.2,0,0,1) both',
  '&[data-drag] button': { transition: 'none' },
})
const Volume = styled(Pressable)({
  '--width': 'min(49.2cqw,64cqh,236px)',
  '--offset': 'calc(var(--slot) + var(--drag,0))',
  '--distance': 'max(var(--offset),calc(-1 * var(--offset)))',
  '--aside': 'min(1,var(--distance))',
  '--shift': 'calc(var(--offset) * (var(--width) / 2 + 26.6cqw))',
  position: 'absolute',
  left: '50%',
  top: '49%',
  width: 'var(--width)',
  borderRadius: '4px 10px 10px 4px',
  backgroundImage: 'none',
  transform: 'translate(calc(-50% + var(--shift)),calc(-50% + var(--aside) * 5px)) perspective(800px) rotateZ(calc(var(--offset) * 2.6deg)) rotateY(calc(var(--offset) * -13deg)) scale(calc(1 - var(--aside) * .196))',
  opacity: 'calc(1 - var(--aside) * .19 - max(0,var(--distance) - 1) * 2)',
  transition: 'transform .43s cubic-bezier(.19,.83,.2,1),opacity .34s',
  '& > span[data-title]': { borderRadius: 'inherit', boxShadow: '1px 2px 0 #e0d9cd,1px 3px 0 #625972,1px 4px 0 #282035,0 16px 25px -10px #1d122375,0 3px 5px #291c3229' },
  '& > span[data-title]::after': { background: 'linear-gradient(90deg,#fff3,transparent 1%,#0002 4%,#fff2 5.5%,transparent 7%)' },
  '&[data-current]': { zIndex: 1 },
  '& > span[data-title] > i': { opacity: 'calc(1 - var(--aside))', transition: 'opacity .25s' },
})
const Dots = styled('div')({
  display: 'flex',
  gap: 7,
  justifyContent: 'center',
  alignItems: 'center',
  height: 'var(--dots,24px)',
  '& > i': { height: 5, width: 5, background: role('on-surface-variant'), opacity: 0.15, borderRadius: corner.joint, transition: 'width .3s,opacity .3s' },
  '& > [data-active]': { width: 16, opacity: 0.65 },
})

/** 只挂载画面内和即将滑入的书。首尾相接，滑动不打开阅读器。 */
export function Carousel({ books, book, onOpen }: { books: Book[]; book: Book; onOpen(): void }) {
  const { t } = useTranslation('shelf')
  const hold = useLongPress()
  const from = useRef<{ x: number; y: number; id: number; time: number; pitch: number } | null>(null)
  const dragged = useRef(false)
  const count = books.length
  const at = books.findIndex((b) => b.id === book.id)
  const relative = (slot: number) => books[(at + slot + count) % count]
  const cancel = (stage: HTMLElement) => {
    from.current = null
    delete stage.dataset.drag
    stage.style.removeProperty('--drag')
  }
  const pick = (slot: number) => {
    const next = relative(slot)
    if (next) setSettings({ openBookId: next.id })
  }
  const slots = count === 1 ? [0] : count < 5 ? [-1, 0, 1] : [-2, -1, 0, 1, 2]
  const dots = Math.min(8, count)
  return (
    <>
      <Stage
        data-testid={ids.shelf.carousel}
        role="group"
        aria-label={t('others')}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || (window.visualViewport?.scale ?? 1) > 1.02) {
            cancel(e.currentTarget)
            return
          }
          dragged.current = false
          if (e.pointerType === 'touch' && (e.clientX < 28 || e.clientX > window.innerWidth - 28)) return
          const center = e.currentTarget.querySelector<HTMLElement>('[data-current]')
          if (count > 1 && center) from.current = { x: e.clientX, y: e.clientY, id: e.pointerId, time: e.timeStamp, pitch: center.offsetWidth / 2 + e.currentTarget.clientWidth * 0.266 }
        }}
        onPointerMove={(e) => {
          const start = from.current
          if (!start || start.id !== e.pointerId) return
          const x = e.clientX - start.x
          if (!dragged.current) {
            const y = Math.abs(e.clientY - start.y)
            if (y > 10 && y >= Math.abs(x)) {
              from.current = null
              return
            }
            if (Math.abs(x) < 11 || Math.abs(x) < 1.5 * y) return
            dragged.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            e.currentTarget.dataset.drag = ''
          }
          e.currentTarget.style.setProperty('--drag', String(Math.max(-1, Math.min(1, x / start.pitch))))
        }}
        onPointerUp={(e) => {
          const start = from.current
          if (!start || start.id !== e.pointerId) return
          cancel(e.currentTarget)
          const dx = e.clientX - start.x
          if (dragged.current && (Math.abs(dx) > Math.min(64, e.currentTarget.clientWidth * 0.14) || (Math.abs(dx) > 24 && e.timeStamp - start.time < 220))) pick(dx < 0 ? 1 : -1)
        }}
        onPointerCancel={(e) => cancel(e.currentTarget)}
        onLostPointerCapture={(e) => {
          if (e.target === e.currentTarget) cancel(e.currentTarget)
        }}
        onClickCapture={(e) => {
          if (dragged.current && e.detail) {
            e.preventDefault()
            e.stopPropagation()
          }
        }}
        onKeyDown={(e) => {
          if (count > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault()
            pick(e.key === 'ArrowLeft' ? -1 : 1)
          }
        }}
      >
        {slots.map((slot) => {
          const item = relative(slot)
          if (!item) return null
          const outside = Math.abs(slot) > 1
          return (
            <Volume
              key={count === 2 ? slot : item.id}
              data-testid={slot ? ids.shelf.spine : ids.shelf.art}
              data-id={item.id}
              data-current={slot ? undefined : ''}
              inert={outside}
              style={{ '--slot': slot } as CSSProperties}
              aria-label={t(slot ? 'spine' : 'open', { title: item.title })}
              title={[item.title, item.author].filter(Boolean).join(' · ')}
              onClick={() => (slot ? pick(slot) : onOpen())}
              {...hold(bookActions.at(item.id))}
            >
              <Jacket face={faceOf(item)} {...(slot ? {} : { morph: item.id })} />
            </Volume>
          )
        })}
      </Stage>
      <Dots aria-hidden="true">{count > 1 && books.slice(0, dots).map((item, i) => <i key={item.id} data-active={i === Math.round((at * (dots - 1)) / (count - 1)) ? '' : undefined} />)}</Dots>
    </>
  )
}
