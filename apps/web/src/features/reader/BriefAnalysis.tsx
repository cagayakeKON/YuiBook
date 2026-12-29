import { styled } from '@mui/material/styles'
import { type PointerEvent, type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, rising, role, SAFE_BOTTOM, sinking } from '../../theme/index.ts'
import { Button, useIsLeaving } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { sentenceOf } from './dom.ts'
import { size, unit } from './look.ts'
import { annotationTop, withRuby } from './placing.ts'
import { SplitBar } from './SplitBar.tsx'
import { reader } from './store.ts'
import { Translation } from './Translation.tsx'
import { readingArea } from './visible.ts'

const Box = styled('section')({
  ...unit,
  position: 'absolute',
  zIndex: 5,
  marginInline: 'auto',
  inset: 'auto 0 var(--keyboard,0px)',
  width: 'min(100%,660px)',
  '&[data-mode=peek] > div': { ...rising, '[data-leaving] &': sinking },
  '&[data-mode=inline]': { width: 'min(calc(100% - 20px),480px)', bottom: 'auto' },
})
const Body = styled('div')({
  padding: `0 12px calc(8px + ${SAFE_BOTTOM})`,
  background: role('paper'),
  color: role('on-surface'),
  borderRadius: `${corner.outer}px ${corner.outer}px 0 0`,
  boxShadow: '0 0 0 1px #0001,0 6px 28px #0003',
  '[data-mode=inline] > &': {
    '& > [data-grip]': { paddingTop: 3, '&::before': { display: 'none' } },
    '& > footer': { marginTop: 2 },
    borderRadius: corner.panel,
    paddingBottom: 6,
    animation: 'lift .14s ease-out',
  },
  '& > footer': { display: 'flex', justifyContent: 'flex-end', '& button': { minHeight: 44 } },
})
const Lead = styled('div')({ overflow: 'hidden auto', overscrollBehavior: 'contain', maxHeight: '28dvh', padding: '2px 6px 4px', fontSize: size(17), lineHeight: 1.65, overflowWrap: 'anywhere', '& > div:first-of-type': { paddingLeft: 12, borderLeft: `3px solid ${role('primary')}` } })
const Grip = styled('div')({ touchAction: 'none', paddingTop: 12, position: 'relative', '&::before': { content: '""', position: 'absolute', left: 'calc(50% - 18px)', top: 7, width: 36, height: 4, borderRadius: corner.joint, background: role('outline-variant') } })
const Quote = styled('div')({})
const Text = styled('div')({ fontWeight: 550 })

export function BriefAnalysis({ book, ex, inline, track, onFallback, onEdit, onListenOnce, extra }: { book: Book; ex: Explaining; inline: boolean; track: RefObject<HTMLElement | null>; onFallback(): void; onEdit(): void; onListenOnce(): void; extra: ReactNode }) {
  const { t } = useTranslation('reader')
  const root = useRef<HTMLElement>(null)
  const drag = useRef<number | null>(null)
  const leaving = useIsLeaving()
  const index = ex.s.index
  useLayoutEffect(() => {
    const page = track.current
    const box = root.current
    if (!box || !page || leaving) return
    if (!inline) {
      box.style.top = ''
      return
    }
    const place = () => {
      const sentence = sentenceOf(page, index)
      if (!sentence) return
      const lines = withRuby(
        [...sentence.getClientRects()].filter((r) => r.right > 0 && r.left < innerWidth),
        [...sentence.querySelectorAll('rt')].map((rt) => rt.getBoundingClientRect()),
      )
      if (!lines.length) return
      const top = annotationTop({ top: Math.min(...lines.map((r) => r.top)), bottom: Math.max(...lines.map((r) => r.bottom)) }, readingArea(page), box.offsetHeight)
      if (top === null) {
        box.style.top = ''
        onFallback()
      } else box.style.top = `${top}px`
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(box)
    watch.observe(page)
    page.addEventListener('scroll', place)
    page.addEventListener('transitionend', place)
    return () => {
      watch.disconnect()
      page.removeEventListener('scroll', place)
      page.removeEventListener('transitionend', place)
    }
  }, [track, index, inline, leaving, onFallback])
  const start = (e: PointerEvent<HTMLElement>) => {
    if (inline || !e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return
    drag.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const finish = (e: PointerEvent<HTMLElement>) => {
    if (drag.current === null) return
    const by = e.clientY - drag.current
    drag.current = null
    if (by > 50) reader.close()
    if (by < -40) reader.expand(true)
  }
  return (
    <Box ref={root} data-testid={ids.reader.analysis} data-id={ex.s.id} data-mode={inline ? 'inline' : 'peek'} data-analysis-sheet={inline || leaving ? undefined : ''} aria-label={t('analysis')}>
      <Body>
        <Grip
          data-grip=""
          data-testid={ids.reader.briefHandle}
          onPointerDown={start}
          onPointerUp={finish}
          onPointerCancel={() => {
            drag.current = null
          }}
        >
          <SplitBar book={book} s={ex.s} onListenOnce={onListenOnce} />
        </Grip>
        <Lead>
          <Translation bookId={book.id} ex={ex} lang={book.lang} Quote={Quote} Text={Text} onWrite={onEdit} extra={extra} />
        </Lead>
        <footer>
          <Button testId={ids.reader.expandAnalysis} iconEnd="chevronRight" onClick={() => reader.expand(true)}>
            {t('opening.expand')}
          </Button>
        </footer>
      </Body>
    </Box>
  )
}
