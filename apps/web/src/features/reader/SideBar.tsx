import { styled } from '@mui/material/styles'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, visuallyHidden } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { player, useIsPlaying, usePlayer } from '../player/index.ts'
import { size } from './look.ts'
import { SaveSentence } from './parts.tsx'
import { reader } from './store.ts'
import { useFontsVersion } from './useViewport.ts'

/** 中间那一处空至少还剩这么宽，才算放得下 */
const SPARE = 8
const Bar = styled('div')({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  padding: '0 10px 0 14px',
  whiteSpace: 'nowrap',
  '& > u': { flex: 1 },
  '& > hr': { flex: 'none', width: 1, height: 20, margin: '0 11px 0 9px', border: 0, background: role('outline-variant') },
  '&& > button': { flex: 'none' },
  '&& > button:not(.play)': { width: 38, height: 40 },
  '&& > .step': { width: 34, color: role('on-surface') },
  '& > .play': {
    height: 36,
    minWidth: 0,
    padding: '0 16px 0 13px',
    gap: 7,
    borderRadius: corner.panel,
    fontSize: size(13),
    fontWeight: 600,
    background: role('primary-container'),
    color: role('primary'),
    '& > .MuiButton-startIcon': { margin: 0, '& > svg': { width: 18, height: 18 } },
    '&::after': { content: '""', position: 'absolute', inset: '-4px 0' },
  },
  '&[data-short] > .play': { padding: '0 11px', '& > .name': visuallyHidden, '&::after': { inset: '-4px -2px' } },
  '@media (pointer: coarse)': { '&& > button:not(.play)': { width: 44, height: 44 }, '&& > .step': { width: 44 } },
  '@container reader-panel (max-width: 360px)': { padding: '0 4px 0 6px', '& > hr': { margin: '0 6px 0 4px' }, '& > .play': { paddingInline: '10px 12px' } },
})

interface SideBarProps {
  book: Book
  s: Sentence
  onStep(delta: number): void
  onListenOnce(): void
  className?: string
}
/** 右边一栏最上面的一行，任何宽度都只有一行：换一句，朗读原句，收藏、更多、关闭。从这里往下读在“更多”里 */
export function SideBar({ book, s, onStep, onListenOnce, className }: SideBarProps) {
  const { t, i18n } = useTranslation(['reader', 'common'])
  const playing = useIsPlaying(book.id)
  const making = usePlayer((x) => x.making && x.playing && x.bookId === book.id)
  const bar = useRef<HTMLDivElement>(null)
  // 按钮上的字有长有短（界面语言、字号），所以量一下，不按宽度猜。放不下时朗读原句只留图标
  const fonts = useFontsVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字、字体变了要重新量
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const fit = () => {
      delete el.dataset.short
      if ((el.querySelector<HTMLElement>(':scope > u')?.offsetWidth ?? 0) < SPARE) el.dataset.short = ''
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [i18n.language, playing, fonts])
  return (
    <Bar ref={bar} className={className} role="toolbar" aria-label={t('analysis')}>
      <IconButton className="step" testId={ids.reader.sentencePrevious} icon="chevronLeft" iconSize={21} label={t('previousSentence')} disabled={s.index === 0} onClick={() => onStep(-1)} />
      <IconButton className="step" testId={ids.reader.sentenceNext} icon="chevronRight" iconSize={21} label={t('nextSentence')} disabled={s.index === book.sentences.length - 1} onClick={() => onStep(1)} />
      <hr />
      <Button className="play" testId={ids.reader.listenOnce} variant="tonal" icon={playing ? 'pause' : 'speak'} busy={making} data-state={playing ? 'playing' : 'paused'} onClick={playing ? () => player.stop() : onListenOnce}>
        <span className="name">{t(playing ? 'bar.pause' : 'playOriginal')}</span>
      </Button>
      <u />
      <SaveSentence book={book} s={s} />
      <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
      <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('closeAnalysis')} onClick={reader.close} />
    </Bar>
  )
}
