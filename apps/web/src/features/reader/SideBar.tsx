import { styled } from '@mui/material/styles'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { player, useIsPlaying, usePlayer } from '../player/index.ts'
import { SaveSentence } from './parts.tsx'
import { reader } from './store.ts'
import { useFontsVersion } from './useViewport.ts'

/** 放不下时一样一样收：先收上一句、下一句的字，再收“从这里朗读”的字、整个收进“更多”，最后朗读原句也只留图标 */
const LEVELS = 4
const SPARE = 16
const Bar = styled('div')({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  whiteSpace: 'nowrap',
  '& > u': { flex: 1 },
  '& > hr': { flex: 'none', width: 1, height: 20, margin: '0 6px', border: 0, background: role('outline-variant') },
  '& > button': { flex: 'none' },
  '& > .text': { height: 44, minWidth: 44, padding: '0 10px', fontSize: typeSize.bodySmall, color: role('on-surface-variant'), '& > .MuiButton-startIcon, & > .MuiButton-endIcon': { margin: 0 } },
  '& > .text:first-of-type': { marginLeft: -10 },
  '& > .play': { height: 44, padding: '0 18px 0 14px', fontSize: typeSize.bodySmall, '& > .MuiButton-startIcon': { margin: 0 } },
  '& > button:last-of-type': { marginRight: -10 },
  '&:is([data-level="1"],[data-level="2"],[data-level="3"],[data-level="4"]) > .step > span:not([class*=Icon])': { display: 'none' },
  '&:is([data-level="2"],[data-level="3"],[data-level="4"]) > .on > span:not([class*=Icon])': { display: 'none' },
  '&:is([data-level="3"],[data-level="4"]) > .on': { display: 'none' },
  '&[data-level="4"] > .play': { padding: '0 11px', '& > span:not([class*=Icon])': { display: 'none' } },
})

interface SideBarProps {
  book: Book
  s: Sentence
  onStep(delta: number): void
  onListenOnce(): void
  onListen(): void
  className?: string
}
/** 右边一栏最上面的一行，任何宽度都只有一行：换一句，朗读原句，收藏、更多、关闭 */
export function SideBar({ book, s, onStep, onListenOnce, onListen, className }: SideBarProps) {
  const { t, i18n } = useTranslation(['reader', 'common'])
  const playing = useIsPlaying(book.id)
  const making = usePlayer((x) => x.making && x.playing && x.bookId === book.id)
  const bar = useRef<HTMLDivElement>(null)
  // 按钮上的字有长有短（界面语言、字号），所以量一下，不按宽度猜
  const fonts = useFontsVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字、字体变了要重新量
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const fit = () => {
      for (let level = 0; level <= LEVELS; level++) {
        el.dataset.level = `${level}`
        // 中间的两处空还留得下，就是放得下
        if ([...el.querySelectorAll<HTMLElement>(':scope > u')].reduce((sum, u) => sum + u.offsetWidth, 0) >= SPARE) break
      }
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [i18n.language, playing, fonts])
  const step = (delta: number) => ({ className: 'text step', 'aria-label': t(delta < 0 ? 'previousSentence' : 'nextSentence'), title: t(delta < 0 ? 'previousSentence' : 'nextSentence'), onClick: () => onStep(delta) })
  return (
    <Bar ref={bar} className={className} role="toolbar" aria-label={t('analysis')}>
      <Button testId={ids.reader.sentencePrevious} icon="chevronLeft" disabled={s.index === 0} {...step(-1)}>
        <span>{t('previousSentence')}</span>
      </Button>
      <Button testId={ids.reader.sentenceNext} iconEnd="chevronRight" disabled={s.index === book.sentences.length - 1} {...step(1)}>
        <span>{t('nextSentence')}</span>
      </Button>
      <u />
      <Button className="play" testId={ids.reader.listenOnce} variant="tonal" icon={playing ? 'pause' : 'speak'} busy={making} data-state={playing ? 'playing' : 'paused'} aria-label={t(playing ? 'bar.pause' : 'playOriginal')} onClick={playing ? () => player.stop() : onListenOnce}>
        <span>{t(playing ? 'bar.pause' : 'playOriginal')}</span>
      </Button>
      <Button className="text on" testId={ids.reader.listen} icon="play" aria-label={t('listenFromHere')} title={t('listenFromHere')} onClick={onListen}>
        <span>{t('listenFromHere')}</span>
      </Button>
      <u />
      <SaveSentence book={book} s={s} />
      <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
      <hr />
      <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('closeAnalysis')} onClick={reader.close} />
    </Bar>
  )
}
