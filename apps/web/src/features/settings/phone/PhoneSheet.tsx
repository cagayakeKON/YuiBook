import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ids } from '../../../testids.ts'
import { corner, elevation, motion, role, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, typeSize } from '../../../theme/index.ts'
import { Pressable, useToastPlace } from '../../../ui/index.ts'
import { PhoneIcon } from './icons.tsx'

const Shade = styled('div')({
  position: 'fixed',
  inset: 0,
  zIndex: 1300,
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  background: 'light-dark(rgba(23, 16, 41, 0.36), rgba(0, 0, 0, 0.56))',
})

const SheetPanel = styled('div')({
  width: '100%',
  maxWidth: 600,
  maxHeight: '88dvh',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  background: role('paper'),
  color: role('on-surface'),
  borderRadius: `${corner.surfaceLarge}px ${corner.surfaceLarge}px 0 0`,
  boxShadow: elevation.float,
  padding: `8px calc(20px + ${SAFE_RIGHT}) calc(22px + ${SAFE_BOTTOM}) calc(20px + ${SAFE_LEFT})`,
  outline: 'none',
  '@media (max-width: 362px)': { paddingInline: `calc(15px + ${SAFE_LEFT}) calc(15px + ${SAFE_RIGHT})` },
  '@media (prefers-reduced-motion: no-preference)': {
    animation: `phone-sheet-rise .2s ${motion.ease}`,
  },
  '@keyframes phone-sheet-rise': {
    from: { transform: 'translateY(20px)', opacity: 0.3 },
    to: { transform: 'none', opacity: 1 },
  },
})

const SheetHead = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  touchAction: 'none',
  margin: '2px 0 10px',
})

const SheetTitle = styled('h2')({
  fontSize: typeSize.subtitleLarge,
  lineHeight: '26px',
  fontWeight: 600,
  flex: 1,
  minWidth: 0,
  overflowWrap: 'anywhere',
})

const CloseBtn = styled(Pressable)({
  '&&': {
    minWidth: 44,
    '&[data-done]': { color: role('primary'), fontSize: typeSize.bodySmall, fontWeight: 600 },
    height: 44,
    display: 'grid',
    placeItems: 'center',
    flex: 'none',
    borderRadius: corner.pill,
    color: role('on-surface'),
  },
})

const FOCUSABLE = 'button:not([disabled],[tabindex="-1"]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

const Handle = styled('div')({
  padding: '1px 0 5px',
  touchAction: 'none',
  '&::before': { content: '""', display: 'block', margin: '0 auto', width: 38, height: 4, borderRadius: corner.tick, background: role('outline-variant') },
})

export function PhoneSheet({ title, onClose, children, done }: { title: string; onClose(): void; children: ReactNode; done?: boolean }) {
  const { t } = useTranslation(['common', 'settings'])
  const drag = useRef<number | null>(null)
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useToastPlace('dialog')

  useEffect(() => {
    const target = panelRef.current?.querySelector<HTMLElement>('[aria-pressed="true"], [aria-checked="true"]') ?? closeRef.current ?? panelRef.current
    target?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      if (!items.length) return
      const first = items[0]
      const last = items.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return createPortal(
    <Shade
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <SheetPanel ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={ids.settings.sheet} tabIndex={-1}>
        <div
          data-testid={ids.settings.sheetHandle}
          onPointerDown={(event) => {
            if (!event.isPrimary || (event.target as Element).closest('button')) return
            drag.current = event.clientY
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onPointerUp={(event) => {
            if (drag.current !== null && event.clientY - drag.current > 56) onClose()
            drag.current = null
          }}
        >
          <Handle aria-hidden="true" />
          <SheetHead>
            <SheetTitle id={titleId}>{title}</SheetTitle>
            <CloseBtn ref={closeRef} data-testid={ids.settings.sheetClose} data-done={done || undefined} aria-label={done ? t('settings:phone.done') : t('action.close')} onClick={onClose}>
              {done ? t('settings:phone.done') : <PhoneIcon name="close" />}
            </CloseBtn>
          </SheetHead>
        </div>
        {children}
      </SheetPanel>
    </Shade>,
    document.body,
  )
}
