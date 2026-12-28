import { styled } from '@mui/material/styles'
import { memo, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, endOf, timelineOf } from '../../data/index.ts'
import { barsOf, clock, type playbackRange } from '../../engine/time.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, radius, role, typeSize } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'
import { player } from '../player/index.ts'

const Rail = styled('div')({
  '--rest': `color-mix(in srgb, ${role('on-surface-variant')} 35%, var(--player-bg))`,
  '--tall': '6px',
  flex: 1,
  minWidth: 0,
  height: 48,
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  cursor: 'pointer',
  touchAction: 'none',
  borderRadius: radius.small,
  outlineOffset: -3,
  '@media (hover: hover)': { '&:hover': { '--tall': '10px' } },
  '&[data-held]': { '--tall': '10px' },
  '& > i': { flex: 'var(--seconds) 1 0', minWidth: 1, height: 'var(--tall)', borderRadius: corner.tick, background: 'var(--rest)', transition: 'height .15s' },
  '& > i[data-at=done]': { background: role('primary') },
  // 句段很窄时也给播放位置留一枚清晰的滑块，不占用时间轴的点击宽度。
  '& > i[data-at=here]': {
    position: 'relative',
    '--cursor': '0%',
    background: `linear-gradient(90deg, ${role('primary')} var(--cursor), var(--rest) 0)`,
    '&::after': { content: '""', position: 'absolute', left: 'var(--cursor)', top: '50%', transform: 'translate(-50%,-50%)', width: 5, height: 20, borderRadius: corner.joint, background: role('primary'), boxShadow: '0 0 0 2px var(--player-bg)', pointerEvents: 'none' },
  },
  '&[data-playing] > i[data-at=here]': { '--cursor': 'clamp(0%, var(--part, 0%), 100%)' },
  '& > i[data-hover]': { height: 14 },
  '& > i[data-hover]:not([data-at])': { background: role('primary') },
  // 句子很多时一段一段挨在一起
  '&[data-many]': { gap: 0, '& > i': { borderRadius: 0 } },
  '& > i:first-of-type': { borderStartStartRadius: corner.joint, borderEndStartRadius: corner.joint },
  '& > i:last-of-type': { borderStartEndRadius: corner.joint, borderEndEndRadius: corner.joint },
})
const Tip = styled('div')({
  position: 'absolute',
  zIndex: 8,
  left: 0,
  bottom: 'calc(100% + 6px)',
  width: 'max-content',
  maxWidth: 'min(360px, calc(100% - 16px))',
  padding: '10px 16px',
  borderRadius: radius.row,
  background: 'var(--player-bg)',
  outline: 'var(--player-edge)',
  boxShadow: 'var(--player-shadow)',
  color: role('on-surface'),
  fontSize: typeSize.bodySmall,
  lineHeight: 1.6,
  pointerEvents: 'none',
  ...ellipsis,
  '& > small': { fontSize: typeSize.captionSmall, marginRight: 8, color: role('primary'), fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
})

type TimelineProps = Pick<ReturnType<typeof playbackRange>, 'first' | 'count' | 'start'> & { book: Book; at: number; playing: boolean; onPlay(index: number): void; onStep(delta: number): void }

/** 每一小段是一句话，长短按时间。句子太多时几句合成一段。点或拖，总是落到一句的开头 */
export const Timeline = memo(function Timeline({ book, first, count, start, at, playing, onPlay, onStep }: TimelineProps) {
  const { t } = useTranslation(['sound', 'player', 'common'])
  const rail = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState(false)
  const [over, setOver] = useState<{ index: number; x: number } | null>(null)
  const time = timelineOf(book)
  const chapterTitle = useChapterTitle()
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const node = rail.current
    if (!node) return
    if (typeof ResizeObserver !== 'function') {
      setWidth(node.clientWidth)
      return
    }
    let frame = 0
    const observer = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? node.clientWidth)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setWidth((old) => (old === next ? old : next)))
    })
    observer.observe(node)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])
  const bars = useMemo(() => barsOf(time, first, count, width), [time, first, count, width])
  const here = bars.findIndex((b) => at >= b.from && at < b.to)
  // 这一句读到哪里了，直接改颜色的分界，不用重画整条
  useEffect(() => {
    const el = rail.current?.children[here] as HTMLElement | undefined
    const bar = bars[here]
    if (!el || !bar || (!playing && player.pausedIndex(book.id) !== at)) return
    const from = time.starts[bar.from] ?? 0
    const span = endOf(time, bar.to - 1) - from
    const draw = () => el.style.setProperty('--part', `${Math.max(4, ((player.time() - from) / Math.max(0.01, span)) * 100)}%`)
    draw()
    if (!playing) return
    const id = setInterval(draw, 90)
    return () => clearInterval(id)
  }, [here, bars, playing, time, at, book.id])
  // 横屏时间轴的父元素是 display: contents，按提示实际定位的播放条限位。
  useLayoutEffect(() => {
    const el = tip.current
    const box = el?.offsetParent?.getBoundingClientRect()
    if (el && box && over) el.style.left = `${Math.max(8, Math.min(box.width - el.offsetWidth - 8, over.x - box.left - el.offsetWidth / 2))}px`
  }, [over])

  const hit = (x: number) => {
    const all = [...(rail.current?.children ?? [])]
    const n = all.findIndex((e) => x < e.getBoundingClientRect().right)
    const bar = bars[n < 0 ? bars.length - 1 : n]
    if (!bar) return first
    const box = all[n]?.getBoundingClientRect()
    if (!box || (n === bars.length - 1 && x >= box.right - 1)) return bar.to - 1
    if (bar.to - bar.from === 1) return bar.from
    // 几句合成的一段：按点的位置算是哪一句
    const from = time.starts[bar.from] ?? 0
    const second = from + (Math.max(0, x - box.left) / Math.max(1, box.width)) * (endOf(time, bar.to - 1) - from)
    let i = bar.from
    while (i + 1 < bar.to && (time.starts[i + 1] ?? 0) <= second) i++
    return i
  }
  const point = (e: PointerEvent) => setOver({ index: hit(e.clientX), x: e.clientX })
  const leave = () => {
    setHeld(false)
    setOver(null)
  }
  const s = over ? book.sentences[over.index] : undefined
  // 远处的章可能还没加载正文。预览用目录里的章名，拖动时不必读取整本书。
  const chapter = over && !s ? book.chapterAt(over.index) : undefined
  return (
    <>
      <Rail
        ref={rail}
        role="slider"
        tabIndex={0}
        className="rail"
        aria-label={t('position')}
        aria-valuemin={first + 1}
        aria-valuemax={first + count}
        aria-valuenow={at + 1}
        aria-valuetext={t('common:sentenceNumber', { n: at + 1 })}
        data-testid={ids.sound.rail}
        data-many={bars.length * 7 > width ? '' : undefined}
        data-playing={playing || player.pausedIndex(book.id) === at ? '' : undefined}
        data-held={held ? '' : undefined}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setHeld(true)
          point(e)
        }}
        onPointerMove={(e) => (held || e.pointerType === 'mouse') && point(e)}
        onPointerLeave={() => !held && setOver(null)}
        onPointerCancel={leave}
        onPointerUp={(e) => {
          if (!held) return
          leave()
          onPlay(hit(e.clientX))
        }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
          if (!step) return
          e.preventDefault()
          e.stopPropagation()
          onStep(step)
        }}
      >
        {bars.map((b, i) => (
          <i key={b.from} data-at={here >= 0 && i < here ? 'done' : i === here ? 'here' : undefined} data-hover={(over && over.index >= b.from && over.index < b.to) || undefined} style={{ '--seconds': (endOf(time, b.to - 1) - (time.starts[b.from] ?? 0)).toFixed(2) } as React.CSSProperties} />
        ))}
      </Rail>
      {over && count > 0 && (
        <Tip ref={tip}>
          <small data-testid={ids.sound.previewTime}>{clock((time.starts[over.index] ?? start) - start)}</small>
          <BookText lang={book.lang}>{s?.text ?? (chapter && chapterTitle(chapter))}</BookText>
        </Tip>
      )}
    </>
  )
})
