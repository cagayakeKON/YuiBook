import { styled } from '@mui/material/styles'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { endOf, faceOf, timelineOf, useBackgroundPlayback, useData, useSettings } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { colorVars, corner, DEFAULT_SEED, elevation, ellipsis, heroSurface, miniPlayer, radius, rail, role, SAFE_BOTTOM, seedForThemeColor, typeSize, wearColors } from '../../theme/index.ts'
import { BookText, IconButton, PlaybackGlyph, Pressable, Seal, useThemeColorPreview } from '../../ui/index.ts'
import { player, usePlayer } from './player.ts'

const Bar = styled('div')(({ theme }) => ({
  position: 'absolute',
  zIndex: 12,
  left: 8,
  right: 8,
  bottom: `calc(${miniPlayer.phone.bottom}px + ${SAFE_BOTTOM})`,
  maxWidth: 720,
  height: miniPlayer.phone.height,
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
  '@media (max-width:375px)': { gridTemplateColumns: 'minmax(0,1fr) auto', gap: 5, '& > :first-child': { display: 'none' } },
  '& > u': { position: 'absolute', left: 0, bottom: 0, height: 3, background: role('accent') },
  [theme.breakpoints.up('sm')]: { left: rail.narrow + 24, right: 40, bottom: `calc(${miniPlayer.wide.bottom}px + ${SAFE_BOTTOM})`, height: miniPlayer.wide.height, borderRadius: corner.round, gap: 14, padding: '0 12px 0 16px', '--seal': '44px' },
  [theme.breakpoints.up('lg')]: { left: `calc(var(--rail) + 24px)` },
  '@media (max-height:560px) and (min-width:600px)': { bottom: `calc(${miniPlayer.short.bottom}px + ${SAFE_BOTTOM})`, height: miniPlayer.short.height },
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
const Controls = styled('div')(({ theme }) => ({ display: 'flex', alignItems: 'center', gap: 4, '& button::after': { inset: 0 }, [theme.breakpoints.down('sm')]: { gap: 0, '& > button': { width: 44, height: 44 } } }))

/** 离开阅读以后，还在听的那一句留在下面 */
export function MiniPlayer() {
  const { t } = useTranslation('player')
  const go = useGo()
  const background = useBackgroundPlayback((s) => s.on)
  // 临时念一个词、一句话时，条上还是原来在听的书，只是停着
  const { bookId, index, playing, making } = usePlayer((s) => ({ bookId: s.bookId, index: s.index, playing: s.playing, making: s.making && s.playing }))
  const book = useData((s) => s.library.book(bookId))
  const root = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLElement>(null)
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
  useLayoutEffect(() => {
    if (!book) return
    const timeline = timelineOf(book)
    const draw = () => {
      const from = timeline.starts[index] ?? 0
      const part = Math.max(0, player.time() - from)
      if (line.current) line.current.style.width = `${((from + Math.min(part, endOf(timeline, index) - from)) / timeline.duration) * 100}%`
    }
    draw()
    if (!playing) return
    const id = setInterval(draw, 120)
    return () => clearInterval(id)
  }, [book, index, playing])
  if (!background || !book) return null
  const s = book.sentences[index]
  return (
    <Bar ref={root} role="region" aria-label={t('now')} data-testid={ids.player.mini} data-id={`${book.id}/${s?.id}`} data-state={playing ? 'playing' : 'paused'}>
      <Seal face={faceOf(book)} size="var(--seal)" />
      <Line data-testid={ids.player.miniOpen} title={t('back')} onClick={() => go(paths.read(book.id), { book: book.id })}>
        <BookText as="b" lang={book.lang}>
          {s?.text ?? ''}
        </BookText>
        <small>{s?.translation || book.title}</small>
      </Line>
      <Controls>
        <IconButton className="skip" testId={ids.player.miniPrevious} size="medium" icon="previous" label={t('previous')} onClick={() => player.step(-1)} />
        <IconButton testId={ids.player.miniToggle} size="medium" tone="accent" busy={making} glyph={<PlaybackGlyph aria-hidden="true" data-playing={playing ? '' : undefined} />} label={playing ? t('pause') : t('play')} onClick={player.toggle} sx={playing ? { borderRadius: corner.field } : {}} />
        <IconButton className="skip" testId={ids.player.miniNext} size="medium" icon="next" label={t('next')} onClick={() => player.step(1)} />
        <IconButton testId={ids.player.miniClose} size="medium" icon="close" label={t('close')} onClick={player.dismiss} />
      </Controls>
      <u ref={line} />
    </Bar>
  )
}
/** 播放条现在露不露出来，外壳要给它留地方。只有开着后台播放且在听书时才有：单独念一个词、一句话时不出现，也不把正在听的那条藏起来 */
export const useMiniPlayer = (): boolean => {
  const background = useBackgroundPlayback((s) => s.on)
  return usePlayer((s) => background && s.bar && s.bookId !== null)
}
