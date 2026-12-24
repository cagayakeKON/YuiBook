import { styled } from '@mui/material/styles'
import { type CSSProperties, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, nextRate, timelineOf, useSettings, usesRecording } from '../../data/index.ts'
import { barMargin, isBarFull, type ReaderLayout } from '../../engine/layout.ts'
import { clock } from '../../engine/time.ts'
import { ids } from '../../testids.ts'
import { corner, elevation, heroSurface, motion, radius, role, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { player, setGap, setLoop, setRate, usePlayer, useSpeechOn } from '../player/index.ts'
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
  transition: 'opacity .2s',
  viewTransitionName: 'reader-bar',
  container: 'player / inline-size',
  // 横屏往下滚：正文到播放条就慢慢变淡，不从它的四边露出半行字
  '&[data-flow]::before': { content: '""', position: 'absolute', zIndex: -1, inset: `-${FADE * 2}px 0 -20px`, background: `linear-gradient(transparent, ${role('surface')} 60%)` },
  '&[data-tall]': { bottom: 0, paddingBottom: `calc(8px + ${SAFE_BOTTOM})`, background: role('surface'), '&::before': { content: '""', position: 'absolute', left: 0, right: 0, bottom: '100%', height: FADE, background: `linear-gradient(transparent, ${role('surface')})` } },
  '&[data-calm]': { opacity: 0, '& > div': { pointerEvents: 'none' } },
  '@media (max-height:560px) and (min-width:600px)': { bottom: 8 },
})
const Bar = styled('div')(({ theme }) => ({
  ...heroSurface,
  pointerEvents: 'auto',
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  height: 68,
  padding: '0 12px 0 10px',
  borderRadius: corner.player,
  boxShadow: elevation.bar,
  '& > time': { fontSize: typeSize.caption, fontVariantNumeric: 'tabular-nums' },
  [theme.containerQueries('player').down(520)]: { '& > .total': { display: 'none' } },
  '@media (max-height:560px) and (min-width:600px)': { height: 60 },
  // 竖屏：时间轴单独一行
  '[data-tall] > &': {
    display: 'grid',
    gridTemplateColumns: '1fr auto 1fr',
    gap: 0,
    height: 'auto',
    padding: '4px 14px 8px',
    borderRadius: radius.outer,
    '& > .rail': { gridColumn: '1/-1', gridRow: 1, height: 36 },
    '& > .now': { gridRow: 2, justifySelf: 'start', paddingLeft: 4 },
    '& > .total': { display: 'none' },
    '& > .controls': { gridRow: 2, gridColumn: 2 },
    '& > .options': { gridRow: 2, gridColumn: 3, justifySelf: 'end' },
  },
}))
const Controls = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flex: 'none',
  '[data-side]:not([data-full]) > div > & > .skip': { display: 'none' },
})
const Options = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flex: 'none',
  '& > button': { height: 44, minWidth: 44, padding: '0 9px', borderRadius: radius.outer - 6, '&[aria-pressed=true]': { backgroundColor: role('on-hero'), color: role('hero') } },
  '& > .rate': { fontSize: typeSize.caption, lineHeight: '24px' },
  '& > .source': { padding: '0 12px' },
  'footer:not([data-full]) > div > &': { '& > .source > span:not(.MuiButton-startIcon), & > .wide': { display: 'none' }, '& > .source > .MuiButton-startIcon': { margin: 0 } },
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
  calm: boolean
  onToggle(): void
  onPlay(index: number): void
}
export function PlayerBar({ book, chapter, layout, at, playing, calm, onToggle, onPlay }: PlayerBarProps) {
  const { t } = useTranslation(['sound', 'player', 'common'])
  const { rate, loop, gap } = useSettings()
  const panel = useReader((s) => s.pop === 'sound')
  const now = useRef<HTMLTimeElement>(null)
  const time = timelineOf(book)
  const start = time.starts[chapter.from] ?? 0
  const end = time.starts[chapter.from + chapter.count] ?? time.duration
  const ai = useSpeechOn() === 'on'
  const making = usePlayer((s) => s.making && s.playing && s.bookId === book.id)
  const source = usesRecording(book) ? t('recording') : ai ? t('ai') : t('system')
  useEffect(() => {
    const draw = () => {
      if (now.current) now.current.textContent = clock(Math.max(0, (playing ? player.time() : (time.starts[at] ?? 0)) - start))
    }
    draw()
    if (!playing) return
    const id = setInterval(draw, 200)
    return () => clearInterval(id)
  }, [playing, at, time, start])
  const step = (delta: number) => player.playBeside(book.id, at, delta)
  return (
    <Root
      data-testid={ids.sound.bar}
      data-state={playing ? 'playing' : 'paused'}
      data-side={layout.side ? '' : undefined}
      data-flow={layout.side && !layout.paged ? '' : undefined}
      data-full={isBarFull(layout) ? '' : undefined}
      data-tall={layout.side ? undefined : ''}
      data-calm={calm ? '' : undefined}
      style={{ '--margin': `${barMargin(layout)}px` } as CSSProperties}
    >
      <Bar>
        <Controls className="controls">
          <IconButton className="skip" testId={ids.sound.previous} size="medium" icon="previous" label={t('player:previous')} hint={t('previous')} onClick={() => step(-1)} />
          <PlayButton testId={ids.sound.toggle} tone="accent" busy={making} icon={playing ? 'pause' : 'play'} label={playing ? t('player:pause') : t('player:play')} hint={playing ? t('pauseHint') : t('playPage')} data-playing={playing ? '' : undefined} onClick={onToggle} />
          <IconButton className="skip" testId={ids.sound.next} size="medium" icon="next" label={t('player:next')} hint={t('next')} onClick={() => step(1)} />
        </Controls>
        <time className="now" ref={now} data-testid={ids.sound.time} />
        <Timeline book={book} chapter={chapter} at={at} playing={playing} onPlay={onPlay} onStep={step} />
        <time className="total">{clock(end - start)}</time>
        <Options className="options">
          <Button className="rate" testId={ids.sound.rate} aria-label={`${t('rate')} ${t('rateValue', { rate })}`} title={t('rate')} onClick={() => setRate(nextRate(rate))}>
            {t('rateValue', { rate })}
          </Button>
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
