import { styled } from '@mui/material/styles'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Chapter } from '../../data/index.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { fonts, radius, role, SAFE_BOTTOM, SAFE_TOP } from '../../theme/index.ts'
import { size } from './look.ts'
import { reader } from './store.ts'

const TOUCH_HINT = 32
const TOUCH_DISTANCE = 140
const WHEEL_DISTANCE = 72
const REST = 180
const Hint = styled('div')({
  position: 'absolute',
  left: 0,
  right: 'var(--panel)',
  zIndex: 3,
  pointerEvents: 'none',
  display: 'flex',
  justifyContent: 'center',
  opacity: 0,
  visibility: 'hidden',
  transform: 'translateY(var(--exit))',
  '&[data-edge="next"]': { bottom: `calc(${SAFE_BOTTOM} + var(--player-space,0px) + 20px)`, '--exit': '24px' },
  '&[data-edge="previous"]': { top: `calc(${SAFE_TOP} + 74px)`, '--exit': '-24px' },
  '&[data-show]': { opacity: 1, visibility: 'visible', transform: 'translateY(var(--offset))', transition: 'none' },
  '@media (prefers-reduced-motion: no-preference)': { transition: 'transform 200ms ease-out, opacity 160ms, visibility 200ms' },
  '@media (prefers-reduced-motion: reduce)': { transform: 'none', '&[data-show]': { transform: 'none' } },
  '& > div': { display: 'none', alignItems: 'center', gap: 10, maxWidth: '85%', padding: '10px 16px', borderRadius: radius.outer, background: role('surface'), color: role('primary'), fontFamily: fonts.ui, fontSize: size(14), boxShadow: '0 2px 14px #0002' },
  '&[data-edge="next"] .next, &[data-edge="previous"] .previous': { display: 'flex' },
  '& b': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: role('on-surface') },
  '& span': { flex: 'none' },
  '& i': { flex: 'none', width: 24, height: 24, borderRadius: '50%', background: 'conic-gradient(currentColor var(--progress),transparent 0)', maskImage: 'radial-gradient(circle,transparent 48%, black 52%)' },
  '& .release, &[data-ready] .more': { display: 'none' },
  '&[data-ready]:not([data-wheel]) .release': { display: 'block' },
  '&[data-wheel] .more': { display: 'block' },
})
type Props = { track: RefObject<HTMLDivElement | null>; chapter: string; previous: Chapter | undefined; next: Chapter | undefined; blocked: boolean }
export function ChapterPull({ track, chapter, previous, next, blocked }: Props) {
  const hint = useRef<HTMLDivElement>(null)
  const { t } = useTranslation('reader')
  const title = useChapterTitle()
  const lastWheel = useRef(-Infinity)
  const before = previous?.id
  const after = next?.id
  useLayoutEffect(() => {
    const root = track.current
    const el = hint.current
    if (!root || !el || blocked) return
    let origin: { x: number; y: number } | undefined
    let distance = 0
    let timer: number | undefined
    let wheel = false
    let turned = false
    const edge = (dir: number) => (dir < 0 ? before && root.scrollTop <= 1 : after && root.scrollTop + root.clientHeight >= root.scrollHeight - 1)
    const reset = () => {
      origin = undefined
      wheel = false
      clearTimeout(timer)
      distance = 0
      el.removeAttribute('data-show')
    }
    const draw = (dy: number) => {
      distance = dy
      const amount = Math.abs(dy)
      const threshold = wheel ? WHEEL_DISTANCE : TOUCH_DISTANCE
      const progress = Math.min(1, amount / threshold)
      el.dataset.edge = dy < 0 ? 'previous' : 'next'
      el.toggleAttribute('data-wheel', wheel)
      el.toggleAttribute('data-ready', amount >= threshold)
      el.style.setProperty('--progress', `${100 * progress}%`)
      el.style.setProperty('--offset', `${Math.sign(dy) * 24 * (1 - progress)}px`)
      el.toggleAttribute('data-show', amount >= (wheel ? 12 : TOUCH_HINT))
    }
    const finish = () => {
      const dir = distance
      const threshold = wheel ? WHEEL_DISTANCE : TOUCH_DISTANCE
      const target = dir < 0 ? before : after
      reset()
      if (turned || Math.abs(dir) < threshold || !target || target === chapter || !edge(dir) || getSelection()?.isCollapsed === false) return
      turned = true
      reader.turnTo(target, dir < 0 ? 'end' : 'start')
    }
    const start = (e: TouchEvent) => {
      reset()
      const p = e.touches[0]
      if (turned || !p || e.touches.length !== 1 || (!edge(-1) && !edge(1)) || (e.target instanceof Element && e.target.closest('button,input,textarea,[role=slider]'))) return
      origin = { x: p.clientX, y: p.clientY }
    }
    const move = (e: TouchEvent) => {
      if (!origin) return
      const p = e.touches[0]
      if (!p || e.touches.length !== 1 || getSelection()?.isCollapsed === false) return reset()
      const dy = origin.y - p.clientY
      if (Math.abs(dy) < 5) return draw(0)
      if (Math.abs(origin.x - p.clientX) > Math.abs(dy) || !edge(dy)) return reset()
      draw(dy)
    }
    const end = (e: TouchEvent) => {
      if (!origin) return
      // 最后一小段回拉可能没有单独的 touchmove，以松手位置为准。
      const p = e.changedTouches[0]
      if (!p || Math.sign(origin.y - p.clientY) !== Math.sign(distance)) return reset()
      distance = origin.y - p.clientY
      finish()
    }
    // 一串滚轮事件必须从边界开始，滚到边界的惯性尾段不计。切章后沿用时间戳。
    const roll = (e: WheelEvent) => {
      const now = performance.now()
      const fresh = now - lastWheel.current > REST
      lastWheel.current = now
      if (turned || origin || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || getSelection()?.isCollapsed === false || !edge(e.deltaY)) return reset()
      if (fresh) {
        reset()
        wheel = true
      }
      if (!wheel) return
      if (distance * e.deltaY < 0) return reset()
      draw(distance + e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientHeight : 1))
      clearTimeout(timer)
      timer = window.setTimeout(finish, REST)
    }
    root.addEventListener('touchstart', start, { passive: true })
    root.addEventListener('touchmove', move, { passive: true })
    root.addEventListener('touchend', end)
    root.addEventListener('touchcancel', reset)
    root.addEventListener('wheel', roll, { passive: true })
    return () => {
      reset()
      root.removeEventListener('touchstart', start)
      root.removeEventListener('touchmove', move)
      root.removeEventListener('touchend', end)
      root.removeEventListener('touchcancel', reset)
      root.removeEventListener('wheel', roll)
    }
  }, [track, blocked, before, after, chapter])
  const label = (c: Chapter, back: boolean) => (
    <div className={back ? 'previous' : 'next'}>
      <i />
      <span className="more">{t(back ? 'previousChapter' : 'nextChapter')}</span>
      <span className="release">{t('releaseChapter')}</span>
      <b>{title(c)}</b>
    </div>
  )
  return (
    <Hint ref={hint} data-testid={ids.reader.chapterPull} role="status">
      {previous && label(previous, true)}
      {next && label(next, false)}
    </Hint>
  )
}
