import { styled } from '@mui/material/styles'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, nextRate, timelineOf, useSettings, usesRecording } from '../../data/index.ts'
import { BAR_MAX, barHasRate, barMargin, isBarFull, type ReaderLayout } from '../../engine/layout.ts'
import { clock } from '../../engine/time.ts'
import { ids } from '../../testids.ts'
import { corner, elevation, heroSurface, motion, radius, rising, role, SAFE_BOTTOM, sinking, typeSize } from '../../theme/index.ts'
import { Button, IconButton, useIsLeaving } from '../../ui/index.ts'
import { player, setGap, setLoop, setRate, usePlayer } from '../player/index.ts'
import { reader, useReader } from './store.ts'
import { Timeline } from './Timeline.tsx'

/** 正文到播放条之前慢慢变淡的一段 */
const FADE = 20
const Root = styled('footer')({
  position: 'absolute',
  zIndex: 5,
  left: 0,
  right: 'var(--panel)',
  bottom: 20,
  padding: '0 var(--margin)',
  pointerEvents: 'none',
  transition: `opacity .2s, translate .28s ${motion.page}`,
  'html[data-opening] &:not([data-closed] *)': { viewTransitionName: 'reader-bar' },
  container: 'player / inline-size',
  // 读到一半点开、收起，才有进出的动作，和解释的走法一样。打开书时跟着书一起出现
  '&[data-entering]': rising,
  '[data-leaving] > &': { zIndex: 4, ...sinking },
  // 横屏往下滚：正文到播放条就慢慢变淡，不从它的四边露出半行字
  '&[data-flow]::before': { content: '""', position: 'absolute', zIndex: -1, inset: `-${FADE * 2}px 0 -20px`, background: `linear-gradient(transparent, ${role('surface')} 60%)` },
  '&[data-tall]': { bottom: 0, paddingBottom: `calc(8px + ${SAFE_BOTTOM})`, background: role('surface'), '&::before': { content: '""', position: 'absolute', left: 0, right: 0, bottom: '100%', height: FADE, background: `linear-gradient(transparent, ${role('surface')})` } },
  '&[data-quiet] > div': {
    backgroundColor: role('surface-container-high'),
    color: role('on-surface'),
    '--icon-fg': role('on-surface'),
    '--text-fg': role('on-surface'),
    boxShadow: 'none',
    '& .rail': { '--rest': role('outline-variant'), '& > i[data-at=done]': { background: role('primary') }, '& > i[data-at=here]': { background: role('primary') } },
  },
  '@media (max-height:560px) and (min-width:600px)': { bottom: 8 },
  '&&[data-compact]': { bottom: 'var(--keyboard,0px)', paddingBottom: 4, opacity: 1, '& > div': { height: 54, paddingBlock: 2, pointerEvents: 'auto', '& > .seek': { display: 'none' }, '& > .lead, & > .controls, & > .options': { gridRow: 1 } } },
})
const Bar = styled('div')(({ theme }) => ({
  ...heroSurface,
  pointerEvents: 'auto',
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  height: 68,
  // 很宽的窗口里不拉满：从播放键到声音来源，一眼看得到
  maxWidth: BAR_MAX,
  marginInline: 'auto',
  padding: '0 12px 0 10px',
  borderRadius: corner.player,
  boxShadow: elevation.bar,
  // 已经为每个控件留足 44px。清掉通用按钮的外扩热区，避免盖住相邻按钮或上方轨道。
  '& button::after': { inset: 0 },
  '& > .seek': { display: 'contents' },
  '& time': { fontSize: typeSize.caption, fontVariantNumeric: 'tabular-nums' },
  [theme.containerQueries('player').down(565)]: { '[data-side] > & .total': { display: 'none' } },
  '@media (max-height:560px) and (min-width:600px)': { height: 60 },
  [theme.containerQueries('player').down(456)]: { '[data-side] > &': { gap: 8, '& .now': { display: 'none' } } },
  // 竖屏：时间轴单独一行
  '[data-tall] > &': {
    // 上面一行只有时间轴，两头是时间；收起在下面一行的左边，离时间轴的末尾远，不会点错
    display: 'grid',
    gridTemplateColumns: 'minmax(max-content,1fr) auto minmax(max-content,1fr)',
    gap: 0,
    height: 'auto',
    padding: '0 10px 6px',
    borderRadius: radius.outer,
    '& > .seek': { gridArea: '1/1/2/-1', display: 'flex', alignItems: 'center', gap: 10, height: 44, padding: '0 8px', '& > .total': { display: 'block' } },
    '& > .lead': { gridArea: '2/1' },
    '& > .controls': { gridArea: '2/2' },
    '& > .options': { gridArea: '2/3', justifySelf: 'end' },
  },
}))
const Controls = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flex: 'none',
})
/** 两头的几个小按钮 */
const Options = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flex: 'none',
  '& > button': { height: 44, minWidth: 44, padding: '0 9px', borderRadius: radius.outer - 6, '&[aria-pressed=true]': { backgroundColor: role('on-hero'), color: role('hero') } },
  '& > .rate': { width: 44, padding: 0, fontSize: typeSize.caption, lineHeight: '24px' },
  // 声音是谁的，总是写出来，不只画一个图标
  '& > .source': { maxWidth: 132, padding: '0 10px', gap: 6, lineHeight: '16px', whiteSpace: 'normal', textAlign: 'left', '& > .MuiButton-startIcon': { margin: 0 } },
  'footer:not([data-full]) > div > &': { '& > .source': { maxWidth: 108, fontSize: typeSize.captionSmall, textWrap: 'balance' }, '& > .wide': { display: 'none' } },
})
const PlayButton = styled(IconButton)({ width: 48, height: 48, borderRadius: corner.surface, transition: `border-radius .2s ${motion.ease}`, '&[data-playing]': { borderRadius: corner.field } })

interface PlayerBarProps {
  book: Book
  /** 时间轴只画正在看的这一章 */
  chapter: Chapter
  layout: ReaderLayout
  /** 停在、或者正在读第几句 */
  at: number
  playing: boolean
  onCollapse(): void
  /** 不是跟着书一起打开的，是后来才出来的 */
  entering: boolean
  quiet?: boolean
  compact?: boolean
  onToggle(): void
  onPlay(index: number): void
}
export function PlayerBar({ book, chapter, layout, at, playing, onCollapse, entering, quiet, compact, onToggle, onPlay }: PlayerBarProps) {
  const { t } = useTranslation(['sound', 'player', 'common', 'reader'])
  const { rate, loop, gap } = useSettings()
  const panel = useReader((s) => s.pop === 'sound')
  const [later] = useState(entering)
  const leaving = useIsLeaving()
  const now = useRef<HTMLTimeElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const time = timelineOf(book)
  const start = chapter.from === 0 ? 0 : (time.starts[chapter.from] ?? 0)
  const end = time.starts[chapter.from + chapter.count] ?? time.duration
  const making = usePlayer((s) => s.making && s.playing && s.bookId === book.id)
  const source = usesRecording(book) ? t('recording') : t('ai')
  useEffect(() => {
    const draw = () => {
      if (now.current) now.current.textContent = clock(Math.max(0, (playing || player.pausedIndex(book.id) === at ? player.time() : (time.starts[at] ?? 0)) - start))
    }
    draw()
    if (!playing) return
    const id = setInterval(draw, 200)
    return () => clearInterval(id)
  }, [playing, at, time, start, book.id])
  const step = (delta: number) => player.playBeside(book.id, at, delta)
  const speed = barHasRate(layout) && (
    <Button className="rate" testId={ids.sound.rate} aria-label={`${t('rate')} ${t('rateValue', { rate })}`} title={t('rate')} onClick={() => setRate(nextRate(rate))}>
      {t('rateValue', { rate })}
    </Button>
  )
  return (
    <Root
      data-testid={ids.sound.bar}
      data-reader-player={leaving ? undefined : ''}
      data-entering={later ? '' : undefined}
      data-quiet={quiet && !playing ? '' : undefined}
      data-compact={compact ? '' : undefined}
      data-state={playing ? 'playing' : 'paused'}
      data-side={layout.side ? '' : undefined}
      data-flow={layout.side && !layout.paged ? '' : undefined}
      data-full={isBarFull(layout) ? '' : undefined}
      data-tall={layout.side ? undefined : ''}
      onTouchStart={(e) => {
        const p = e.touches[0]
        touch.current = p && !(e.target as Element).closest('.rail') ? { x: p.clientX, y: p.clientY } : null
      }}
      onTouchEnd={(e) => {
        const p = e.changedTouches[0]
        const start = touch.current
        touch.current = null
        if (p && start && p.clientY - start.y > 48 && Math.abs(p.clientX - start.x) < 32) onCollapse()
      }}
      style={{ '--margin': `${barMargin(layout)}px` } as CSSProperties}
    >
      <Bar>
        {!layout.side && (
          <Options className="lead">
            {!compact && <IconButton testId={ids.reader.barCollapse} icon="chevronDown" label={t('reader:bar.collapse')} size="medium" onClick={onCollapse} />}
            {speed}
          </Options>
        )}
        <Controls className="controls">
          <IconButton className="skip" testId={ids.sound.previous} size="medium" icon="previous" label={t('player:previous')} hint={t('previous')} onClick={() => step(-1)} />
          <PlayButton testId={ids.sound.toggle} tone="accent" busy={making} icon={playing ? 'pause' : 'play'} label={playing ? t('player:pause') : t('player:play')} hint={playing ? t('pauseHint') : t('playPage')} data-playing={playing ? '' : undefined} onClick={onToggle} />
          <IconButton className="skip" testId={ids.sound.next} size="medium" icon="next" label={t('player:next')} hint={t('next')} onClick={() => step(1)} />
        </Controls>
        <div className="seek">
          <time className="now" ref={now} data-testid={ids.sound.time} />
          <Timeline book={book} chapter={chapter} at={at} playing={playing} onPlay={onPlay} onStep={step} />
          <time className="total" title={t('chapterTotal')}>
            {clock(end - start)}
          </time>
        </div>
        <Options className="options">
          {layout.side && speed}
          <IconButton className="wide" testId={ids.sound.loop} icon="loop" iconSize={22} label={t('loop')} hint={t('loopHint')} pressed={loop} onClick={() => setLoop(!loop)} />
          <IconButton className="wide" testId={ids.sound.gap} icon="gap" iconSize={22} label={t('gap')} pressed={gap} onClick={() => setGap(!gap)} />
          <Button className="source" testId={ids.sound.source} icon={usesRecording(book) ? 'audio' : 'speak'} aria-label={`${t('source')} ${source}`} aria-expanded={panel} onClick={() => reader.toggle('sound')}>
            <span>{source}</span>
          </Button>
        </Options>
      </Bar>
    </Root>
  )
}
