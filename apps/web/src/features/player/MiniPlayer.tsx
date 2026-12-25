import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { endOf, faceOf, timelineOf, useData, useSettings } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { colorVars, corner, DEFAULT_SEED, elevation, ellipsis, heroSurface, radius, rail, role, SAFE_BOTTOM, seedForThemeColor, typeSize, wearColors } from '../../theme/index.ts'
import { BookText, IconButton, Pressable, Seal, useThemeColorPreview } from '../../ui/index.ts'
import { player, usePlayer } from './player.ts'

const useShelfControl = create<{ bookId: string | null }>(() => ({ bookId: null }))

/** 只在展开书的主操作整行可见时，由它接替这个播放条。 */
export function useShelfPlayback(bookId: string) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (node.isConnected) useShelfControl.setState({ bookId: entry && entry.intersectionRatio >= 0.98 ? bookId : null })
      },
      { threshold: [0, 0.98, 1], rootMargin: '0px 0px -76px 0px' },
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
      if (useShelfControl.getState().bookId === bookId) useShelfControl.setState({ bookId: null })
    }
  }, [bookId])
  return ref
}

const Bar = styled('div')(({ theme }) => ({
  position: 'absolute',
  zIndex: 12,
  left: 8,
  right: 8,
  bottom: `calc(76px + ${SAFE_BOTTOM})`,
  maxWidth: 720,
  height: 64,
  margin: 'auto',
  borderRadius: radius.inner,
  ...heroSurface,
  boxShadow: elevation.float,
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr) auto',
  alignItems: 'center',
  gap: 10,
  padding: '0 4px 0 12px',
  overflow: 'hidden',
  '--seal': '38px',
  '& > u': { position: 'absolute', left: 0, bottom: 0, height: 3, background: role('accent') },
  [theme.breakpoints.up('sm')]: { left: rail.narrow + 24, right: 40, bottom: 24, height: 72, borderRadius: corner.round, gap: 14, padding: '0 12px 0 16px', '--seal': '44px' },
  [theme.breakpoints.up('lg')]: { left: `calc(var(--rail) + 24px)` },
  '@media (max-height:560px) and (min-width:600px)': { bottom: 12, height: 60 },
}))
const Line = styled(Pressable)(({ theme }) => ({
  minHeight: 52,
  padding: '0 6px',
  margin: '0 -6px',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'stretch',
  '& > b': { fontWeight: 600, fontSize: typeSize.body, lineHeight: '24px', ...ellipsis },
  '& > small': { fontSize: typeSize.caption, lineHeight: '20px', opacity: 0.86, ...ellipsis },
  [theme.breakpoints.up('sm')]: { '& > b': { fontSize: typeSize.bodyLarge, lineHeight: '26px' } },
}))
const Controls = styled('div')(({ theme }) => ({ display: 'flex', alignItems: 'center', gap: 4, '& button::after': { inset: 0 }, [theme.breakpoints.down('sm')]: { '& > .skip': { display: 'none' } } }))

/** 离开阅读以后，还在听的那一句留在下面 */
export function MiniPlayer() {
  const { t } = useTranslation('player')
  const go = useGo()
  const { bookId, index, playing, making, clips, clip, clipPaused } = usePlayer((s) => ({ bookId: s.bookId, index: s.index, playing: s.playing, making: s.making, clips: s.clips, clip: s.clip, clipPaused: s.clipPaused }))
  const one = clips?.[clip]
  const book = useData((s) => s.library.book(one ? one.bookId : bookId))
  const at = one ? (one.index ?? 0) : index
  const root = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLElement>(null)
  const active = playing || (clips !== null && !clipPaused)
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const seed = seedForThemeColor(previewColor ?? themeColor) ?? book?.record.look.seed
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    if (seed) wearColors(el, seed)
    else for (const k of Object.keys(colorVars(DEFAULT_SEED))) el.style.removeProperty(k)
  }, [seed])
  // 读到哪里的那条线，直接改宽度，不用重画整条
  useEffect(() => {
    if (!line.current) return
    if (clips) {
      line.current.style.width = `${((clip + 1) / clips.length) * 100}%`
      return
    }
    if (!book) return
    const timeline = timelineOf(book)
    const draw = () => {
      const from = timeline.starts[at] ?? 0
      const part = Math.max(0, player.time() - from)
      if (line.current) line.current.style.width = `${((from + Math.min(part, endOf(timeline, at) - from)) / timeline.duration) * 100}%`
    }
    draw()
    if (!playing) return
    const id = setInterval(draw, 120)
    return () => clearInterval(id)
  }, [book, at, playing, clips, clip])
  const s = book?.sentences[at]
  const lang = book?.lang ?? (one ? language(one.lang) : null)
  if (!lang) return null
  return (
    <Bar ref={root} role="region" aria-label={t('now')} data-testid={ids.player.mini} data-clip={clips ? clip + 1 : undefined} data-total={clips?.length} data-id={book ? `${book.id}/${s?.id}` : undefined} data-state={active ? 'playing' : 'paused'}>
      {book ? <Seal face={faceOf(book)} size="var(--seal)" /> : <span />}
      <Line data-testid={ids.player.miniOpen} disabled={!book} title={book ? t('back') : undefined} onClick={() => book && go(paths.read(book.id), { state: s ? { sentenceId: s.id } : {} })}>
        <BookText as="b" lang={lang}>
          {s?.text ?? one?.text ?? ''}
        </BookText>
        {clips ? <small>{t('queue', { n: clip + 1, total: clips.length })}</small> : book && <small>{s?.translation || book.title}</small>}
      </Line>
      <Controls>
        <IconButton className="skip" testId={ids.player.miniPrevious} size="medium" icon="previous" label={t('previous')} onClick={() => player.step(-1)} />
        <IconButton testId={ids.player.miniToggle} size="medium" tone="accent" busy={making} icon={active ? 'pause' : 'play'} label={active ? t('pause') : t('play')} onClick={player.toggle} sx={active ? { borderRadius: corner.field } : {}} />
        <IconButton className="skip" testId={ids.player.miniNext} size="medium" icon="next" label={t('next')} onClick={() => player.step(1)} />
        <IconButton testId={ids.player.miniClose} size="medium" icon="close" label={t('close')} onClick={player.dismiss} />
      </Controls>
      <u ref={line} />
    </Bar>
  )
}
/** 播放条现在露不露出来，外壳要给它留地方。单独听一句时不出现 */
export function useMiniPlayer(): boolean {
  const shelf = useShelfControl((s) => s.bookId)
  return usePlayer((s) => (s.clips ? s.clipKind === 'list' : s.bar && s.bookId !== null && s.bookId !== shelf))
}
