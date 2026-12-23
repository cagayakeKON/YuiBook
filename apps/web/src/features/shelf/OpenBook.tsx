import { styled } from '@mui/material/styles'
import { type CSSProperties, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, bodyOf, excerpt, faceOf, firstChapter, percentOf, positionOf, savedSentences, stripLengths, timelineOf, useData, useDataShallow } from '../../data/index.ts'
import { loadPosition } from '../../data/start.ts'
import { clock } from '../../engine/time.ts'
import { paths, useGo } from '../../navigation.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, ellipsis, radius, role, shapeMask } from '../../theme/index.ts'
import { artStyle, BookText, Button, Pressable, Strip, titleLength, titleStyle } from '../../ui/index.ts'
import { listen, useIsPlaying } from '../player/index.ts'
import { bookActions } from './actions.ts'
import { ImportState } from './ImportState.tsx'

const Spread = styled('div')(({ theme }) => ({
  display: 'grid',
  borderRadius: radius.outer,
  position: 'relative',
  animation: 'enter .36s cubic-bezier(.2,0,0,1) both',
  ':root[data-swap] &': { animation: 'none' },
  [theme.containerQueries('page').up(620)]: { gridTemplateColumns: 'minmax(0,5fr) minmax(0,6fr)', gridTemplateRows: 'minmax(0,1fr)', height: 'var(--book-height)' },
}))
const Art = styled(Pressable)(({ theme }) => ({
  position: 'relative',
  overflow: 'hidden',
  containerType: 'size',
  height: 'clamp(200px,31vh,280px)',
  borderRadius: `${radius.outer}px ${radius.outer}px 0 0`,
  background: `74% 50%/cover no-repeat ${role('hero')}`,
  color: '#fff',
  viewTransitionName: 'book',
  ':root[data-swap] &': { viewTransitionName: 'var(--swap-name)' },
  '&::before': { content: '""', position: 'absolute', inset: 0, background: 'linear-gradient(100deg,#0007,transparent 46%)' },
  '& > b': { position: 'absolute', left: 24, top: 24, fontWeight: 600, textShadow: '0 2px 20px #0009', overflow: 'hidden' },
  '& > i': { position: 'absolute', right: 20, bottom: 14, fontSize: 15, lineHeight: '24px', fontWeight: 500, letterSpacing: '.06em', textShadow: '0 1px 10px #000c' },
  '&[data-title=vertical] > b, &[data-title=bottom] > b': {
    writingMode: 'vertical-rl',
    lineHeight: 1.1,
    letterSpacing: '.06em',
    fontSize: 'max(5.5cqh,min(17cqh,calc(80cqh/var(--len))))',
    maxHeight: 'calc(100% - 48px)',
    maxWidth: '66%',
  },
  '&[data-title=level] > b': { right: 24, fontSize: 'min(15cqh,9.5cqw)', lineHeight: 1.08, letterSpacing: '-.018em', textWrap: 'balance' },
  '&[data-title=level] > i': { letterSpacing: 0 },
  '&[data-title=none]::before': { display: 'none' },
  '&[data-title=plain]': {
    color: role('on-hero'),
    '&::before': { inset: 'auto 9% 12% auto', width: 'min(66%,50cqh)', aspectRatio: '1', background: role('accent'), ...shapeMask('inherit') },
    '& > b': { right: 24, textShadow: 'none', lineHeight: 1.1, letterSpacing: '.06em', fontSize: 'clamp(24px,calc(110cqw/var(--len)),64px)' },
  },
  [theme.containerQueries('page').up(620)]: {
    height: '100%',
    borderRadius: `${radius.outer}px 0 0 ${radius.outer}px`,
    '& > b': { left: '7%', top: '7%' },
    '& > i': { right: '7%', bottom: '5%', fontSize: 16 },
    '&[data-title=vertical] > b, &[data-title=bottom] > b': { fontSize: 'max(4.6cqh,min(11cqh,calc(60cqh/var(--len))))', maxHeight: '86%' },
    '&[data-title=level] > b': { right: '8%', fontSize: 'min(8.5cqh,10.5cqw)' },
    '&::after': { content: '""', position: 'absolute', inset: '0 0 0 auto', width: 28, background: 'linear-gradient(90deg,transparent,#0000003d)' },
  },
}))
const RightPage = styled('div')(({ theme }) => ({
  minHeight: 0,
  background: role('paper'),
  borderRadius: `0 0 ${radius.outer}px ${radius.outer}px`,
  padding: '18px 20px 20px',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  ':root[data-swap] &': { viewTransitionName: 'book-page' },
  '& > [data-strip]': { margin: '14px 0 18px' },
  [theme.containerQueries('page').up(620)]: {
    borderRadius: `0 ${radius.outer}px ${radius.outer}px 0`,
    padding: '28px 36px 32px',
    '& > [data-strip]': { margin: '22px 0 24px' },
    '&::before': {
      content: '""',
      position: 'absolute',
      inset: '0 auto 0 0',
      width: 32,
      pointerEvents: 'none',
      background: 'linear-gradient(90deg,light-dark(#0000001a,#0006),light-dark(#00000008,#0002) 45%,transparent)',
    },
  },
  [theme.containerQueries('page').up(1500)]: { padding: '36px 56px 40px' },
  '@media (max-height:560px) and (min-width:600px)': { padding: '16px 24px 18px', '& > [data-strip]': { margin: '10px 0 12px' } },
}))
const Where = styled('p')(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  gap: 16,
  fontSize: 14,
  lineHeight: '22px',
  fontWeight: 500,
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  marginBottom: 10,
  '& > :first-of-type': { fontSize: 15, ...ellipsis },
  '& > :last-child': { flex: 'none' },
  [theme.containerQueries('page').up(620)]: { marginBottom: 18 },
  '@media (max-height:560px) and (min-width:600px)': { marginBottom: 8 },
}))
const Excerpt = styled(Pressable)(({ theme }) => ({
  width: '100%',
  height: 190,
  overflow: 'hidden',
  color: role('on-surface'),
  fontSize: 19,
  fontWeight: 500,
  lineHeight: 'var(--leading)',
  textAlign: 'justify',
  lineBreak: 'strict',
  textSpacingTrim: 'normal',
  backgroundImage: 'none',
  maskImage: 'linear-gradient(#000 60%,transparent)',
  '& > span': { display: 'block', textIndent: 'var(--indent)' },
  '& > span[data-flush]': { textIndent: 0 },
  '& [data-when=before], & [data-when=after]': { color: role('on-surface-variant') },
  '& [data-when=here]': { background: role('secondary-container'), color: role('on-secondary-container'), borderRadius: 6, padding: '.22em 0', boxDecorationBreak: 'clone' },
  '&[data-loose]': { textAlign: 'left' },
  [theme.containerQueries('page').up(620)]: { flex: 1, height: 'auto', fontSize: 'clamp(18px,2.35cqi,27px)' },
  [theme.containerQueries('page').up(940)]: { fontSize: 'clamp(19px,1.9cqi,27px)' },
}))
const Actions = styled('div')(({ theme }) => ({
  display: 'flex',
  gap: 8,
  '& > :first-of-type': { flex: 1 },
  '& > :last-of-type': { minWidth: 112 },
  [theme.containerQueries('page').up(620)]: { '& > :first-of-type': { flex: 'none', minWidth: 136 } },
}))

/** 摊开的那本书：左边是画，右边是停下来的那一段正文 */
export function OpenBook({ book }: { book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const face = faceOf(book)
  const at = useData((s) => positionOf(s, book))
  const saved = useDataShallow((s) => [...savedSentences(s, book)])
  const playing = useIsPlaying(book.id)
  const { lang } = book
  // 读到的那一章还没有读进来
  const here = at < 0 ? firstChapter(book) : book.chapterAt(at)
  const waiting = !!here?.done && !here.blocks
  useEffect(() => {
    if (waiting) void loadPosition(book.id)
  }, [waiting, book.id])
  const many = book.chapters.length > 1
  const total = book.sentences.length
  const text = useRef<HTMLButtonElement>(null)
  const last = useRef(at)
  // 正在播放时，读到下一句就轻轻换过去
  useEffect(() => {
    if (last.current !== at && playing && !prefersReducedMotion()) text.current?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 350, easing: 'cubic-bezier(.2,0,0,1)' })
    last.current = at
  }, [at, playing])
  const open = () => go(paths.read(book.id), { morph: true })
  const menu = bookActions.onContextMenu(book.id)
  const time = timelineOf(book)
  const length = book.recording ? clock(time.duration - (time.starts[Math.max(0, at)] ?? 0)) : t('listenAloud')
  return (
    <Spread data-testid={ids.shelf.openBook} data-id={book.id}>
      <Art data-testid={ids.shelf.art} data-morph="" data-title={titleStyle(face)} aria-label={t('open', { title: book.title })} style={{ ...artStyle(face), '--swap-name': `book-${book.id}`, '--len': titleLength(face), fontFamily: bookFont(lang) } as CSSProperties} onClick={open} onContextMenu={menu}>
        {face.cover !== 'image' && (
          <>
            <b lang={lang.code}>{book.title}</b>
            <i lang={lang.code}>{book.author}</i>
          </>
        )}
      </Art>
      <RightPage>
        <Where>
          <BookText lang={lang}>{many ? here?.title : book.section}</BookText>
          <ImportState bookId={book.id} />
          <span>{at >= bodyOf(book).to - 1 ? t('readAll') : many ? t('readSoFar', { percent: at < 0 ? 0 : percentOf(book, at) }) : at < 0 ? t('common:sentenceTotal', { count: total }) : t('common:sentenceOf', { n: at + 1, total })}</span>
        </Where>
        <Excerpt ref={text} data-testid={ids.shelf.text} data-loose={lang.justify ? undefined : ''} lang={lang.code} title={t('resumeHere')} style={{ fontFamily: bookFont(lang), '--leading': lang.justify ? 2 : 1.75, '--indent': lang.justify ? '1em' : '1.4em' } as CSSProperties} onClick={open}>
          {excerpt(book, at).map((p) => (
            <span key={p.key} data-flush={p.flush || (!lang.justify && p.key === 0) ? '' : undefined}>
              {p.parts.map((s) => (
                <span key={s.index} data-when={s.when}>
                  {s.text}
                </span>
              ))}
            </span>
          ))}
        </Excerpt>
        <div data-strip="">
          <Strip lengths={stripLengths(book)} at={at} marks={new Set(saved)} />
        </div>
        <Actions>
          <Button testId={ids.shelf.read} variant="accent" size="large" onClick={open}>
            {at < 0 ? t('start') : t('resume')}
          </Button>
          <Button testId={ids.shelf.play} variant="tonal" size="large" icon={playing ? 'pause' : 'play'} aria-label={playing ? t('pause') : `${t('play')} ${length}`} onClick={() => listen(book, at)}>
            {playing ? t('pause') : length}
          </Button>
        </Actions>
      </RightPage>
    </Spread>
  )
}
