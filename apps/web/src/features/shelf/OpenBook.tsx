import { styled } from '@mui/material/styles'
import { type CSSProperties, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, bodyOf, excerpt, faceOf, firstChapter, percentOf, positionOf, savedSentences, stripLengths, timelineOf, useBackgroundPlayback, useData, useDataShallow, useSettings, usesRecording } from '../../data/index.ts'
import { loadPosition } from '../../data/start.ts'
import { clock } from '../../engine/time.ts'
import { paths, useGo } from '../../navigation.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, ellipsis, radius, role, shapeMask, typeSize } from '../../theme/index.ts'
import { artStyle, BookText, Button, Cover, faceStyle, holdable, Pressable, Strip, titleLength, titleStyle, useLongPress } from '../../ui/index.ts'
import { CloudText } from '../cloud/index.ts'
import { holdAudio, listen, useIsPlaying } from '../player/index.ts'
import { bookActions } from './actions.ts'
import { ImportState } from './ImportState.tsx'
import { RightPage, Spread, usePaperAction } from './spread.ts'

const Art = styled(Pressable)(({ theme }) => ({
  ...holdable,
  position: 'relative',
  overflow: 'hidden',
  containerType: 'size',
  height: 'clamp(138px,calc(56dvh - 180px),280px)',
  borderRadius: `${radius.outer}px ${radius.outer}px 0 0`,
  background: `74% 50%/cover no-repeat ${role('hero')}`,
  color: '#fff',
  ':root[data-swap] &': { viewTransitionName: 'var(--swap-name)' },
  '&::before': { content: '""', position: 'absolute', inset: 0, background: 'linear-gradient(100deg,#0007,transparent 46%)' },
  '& > b': { position: 'absolute', left: 24, top: 24, fontWeight: 600, textShadow: '0 2px 20px #0009', overflow: 'hidden' },
  '& > i': { position: 'absolute', right: 20, bottom: 14, maxWidth: '85%', ...ellipsis, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 500, letterSpacing: '.06em', textShadow: '0 1px 10px #000c' },
  '&[data-title=vertical] > b, &[data-title=bottom] > b': {
    writingMode: 'vertical-rl',
    lineHeight: 1.1,
    letterSpacing: '.06em',
    fontSize: 'max(5.5cqh,min(17cqh,calc(80cqh/var(--len))))',
    maxHeight: 'calc(100% - 48px)',
    maxWidth: '66%',
  },
  '&[data-title=level] > b': { right: 24, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 4, overflowWrap: 'anywhere', maxHeight: 'calc(100% - 70px)', fontSize: 'clamp(15px,min(15cqh,9.5cqw,calc(255cqw/var(--len))),46px)', lineHeight: 1.08, letterSpacing: '-.018em', textWrap: 'balance' },
  '&[data-title=level] > i': { letterSpacing: 0 },
  // 用户自己的封面整张放在中间，不裁
  '&[data-title=none]': { display: 'grid', placeItems: 'center', padding: 24, '&::before': { display: 'none' } },
  '&[data-title=plain]': {
    color: role('on-hero'),
    '&::before': { inset: 'auto 7% max(48px,16%) auto', width: 'min(38%,36cqh)', aspectRatio: '1', background: role('accent'), ...shapeMask('inherit') },
    '& > b': {
      right: 'min(52%,calc(36cqh + 12%))',
      bottom: 'max(44px,15%)',
      textWrap: 'balance',
      overflowWrap: 'anywhere',
      display: '-webkit-box',
      WebkitBoxOrient: 'vertical',
      WebkitLineClamp: 3,
      textShadow: 'none',
      lineHeight: 1.1,
      letterSpacing: '.06em',
      fontSize: 'clamp(16px,min(15cqh,calc(128cqw/var(--len))),64px)',
    },
  },
  [theme.containerQueries('page').up(620)]: {
    height: '100%',
    borderRadius: `${radius.outer}px 0 0 ${radius.outer}px`,
    '& > b': { left: '7%', top: '7%' },
    '& > i': { right: '7%', bottom: '5%', fontSize: typeSize.body },
    '&[data-title=vertical] > b, &[data-title=bottom] > b': { fontSize: 'max(4.6cqh,min(11cqh,calc(60cqh/var(--len))))', maxHeight: '76%' },
    '&[data-title=level] > b': { right: '8%', fontSize: 'clamp(16px,min(8.5cqh,10.5cqw,calc(275cqw/var(--len))),56px)' },
    '&::after': { content: '""', position: 'absolute', inset: '0 0 0 auto', width: 28, background: 'linear-gradient(90deg,transparent,#0000003d)' },
  },
}))
/** 整张封面最大能放多大 */
const WHOLE = 'min(100cqw,calc(100cqh*2/3))'
/** 控件只按纸页内容区的宽度布局。再窄也是一排，时长一直写在播放按钮上，只是说得短一点。 */
const Controls = styled('div')(({ theme }) => ({
  container: 'reading-actions / inline-size',
  flex: 'none',
  marginTop: 14,
  [theme.containerQueries('page').up(620)]: { marginTop: 22 },
  '@media (max-height:660px)': { marginTop: 8 },
}))
const Track = styled('div')(({ theme }) => ({
  marginBottom: 18,
  [theme.containerQueries('page').up(620)]: { marginBottom: 22 },
  '@media (max-height:660px)': { marginBottom: 10 },
}))
// 读和听一直在一行。字太长时在按钮里换行，两个一起变高，不切掉字
const ReadingActions = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)',
  gap: 12,
  width: '100%',
  '& > button': { width: '100%', minWidth: 0, height: 'auto', minHeight: 50, padding: '6px 12px', lineHeight: '20px', whiteSpace: 'normal', wordBreak: 'keep-all' },
  '& > button:last-of-type': { fontSize: typeSize.bodySmall, backgroundColor: `color-mix(in srgb, ${role('primary')} 10%, ${role('paper')})`, color: role('primary') },
  '& .short': { display: 'none', fontVariantNumeric: 'tabular-nums' },
  '@container reading-actions (max-width: 299px)': {
    gap: 10,
    '& > button': { minHeight: 48, paddingInline: 6 },
    '& > button:last-of-type': { gap: 4, '& > .full': { display: 'none' }, '& > .short': { display: 'inline' } },
  },
})
const Sample = styled('div')({ color: role('primary'), fontSize: typeSize.captionSmall, fontWeight: 600, lineHeight: '20px', marginBottom: 4 })
const Where = styled('p')(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  gap: 16,
  fontSize: typeSize.caption,
  lineHeight: '22px',
  fontWeight: 500,
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  marginBottom: 10,
  '& > :first-of-type': { fontSize: typeSize.bodySmall, ...ellipsis },
  '& > :last-child': { flex: 'none' },
  [theme.containerQueries('page').up(620)]: { marginBottom: 18 },
  '@media (max-height:560px) and (min-width:600px)': { marginBottom: 8 },
}))
const Excerpt = styled(Pressable)(({ theme }) => ({
  width: '100%',
  height: 'clamp(58px,calc(50dvh - 226px),190px)',
  overflow: 'hidden',
  color: role('on-surface'),
  fontSize: typeSize.subtitleLarge,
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
  '& [data-when=here]': { background: role('secondary-container'), color: role('on-secondary-container'), borderRadius: corner.book, padding: '.22em 0', boxDecorationBreak: 'clone' },
  '&[data-loose]': { textAlign: 'left' },
  [theme.containerQueries('page').up(620)]: { flex: 1, height: 'auto', fontSize: 'clamp(18px,2.35cqi,27px)' },
  [theme.containerQueries('page').up(940)]: { fontSize: 'clamp(19px,1.9cqi,27px)' },
}))
/** 摊开的那本书：左边是画，右边是停下来的那一段正文 */
export function OpenBook({ book }: { book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const action = usePaperAction()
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
  const open = () => go(paths.read(book.id), { book: book.id })
  const background = useBackgroundPlayback((s) => s.on)
  /** 开着后台播放，就在书架上念；没有开，就进书里念。正在念的，两种都是停下 */
  const play = () => {
    if (playing || background) return listen(book, at)
    holdAudio()
    go(paths.read(book.id), { book: book.id, play: true })
  }
  const hold = useLongPress()
  const time = timelineOf(book)
  const rate = useSettings((s) => s.rate)
  const left = clock((at < 0 ? time.duration : Math.max(0, time.duration - (time.starts[at] ?? 0))) / rate)
  const length = usesRecording(book) ? t(at < 0 ? 'playTotal' : 'playLeft', { time: left }) : `${t('listenAloud')} ≈ ${left}`
  const progress = t('progressHint', { n: Math.max(0, at + 1), total, saved: saved.length })
  return (
    <Spread data-testid={ids.shelf.openBook} data-id={book.id} data-anchor="open">
      <Art
        title={[book.title, book.author].filter(Boolean).join(' · ')}
        data-testid={ids.shelf.art}
        data-morph={book.id}
        data-title={titleStyle(face)}
        aria-label={t('open', { title: book.title })}
        style={{ ...faceStyle(face), ...artStyle(face), '--swap-name': `book-${book.id}`, '--len': titleLength(face), fontFamily: bookFont(lang) } as CSSProperties}
        onClick={open}
        {...hold(bookActions.at(book.id))}
      >
        {face.cover === 'image' ? (
          <Cover face={face} style={{ width: WHOLE }} />
        ) : (
          <>
            <b lang={lang.code}>{book.title}</b>
            <i lang={lang.code}>{book.author}</i>
          </>
        )}
      </Art>
      <RightPage>
        {book.record.sample && <Sample>{t(!book.explanationState && book.sentences[Math.max(at, 0)]?.translation ? 'sampleReady' : 'sample')}</Sample>}
        <Where>
          <BookText lang={lang}>{many ? here?.title : book.section}</BookText>
          <ImportState bookId={book.id} />
          <span>{at >= bodyOf(book).to - 1 ? t('readAll') : many ? t('readSoFar', { percent: at < 0 ? 0 : percentOf(book, at) }) : at < 0 ? t('common:sentenceTotal', { count: total }) : t('common:sentenceOf', { n: at + 1, total })}</span>
        </Where>
        <CloudText book={book} />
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
        <Controls>
          <Track>
            <div data-strip="" role="img" aria-label={progress} title={progress}>
              <Strip lengths={stripLengths(book)} at={at} marks={new Set(saved)} />
            </div>
          </Track>
          <ReadingActions>
            <Button testId={ids.shelf.read} variant={action} size="large" onClick={open}>
              {at < 0 ? t('start') : t('resume')}
            </Button>
            <Button testId={ids.shelf.play} variant="tonal" size="large" icon={playing ? 'pause' : 'play'} aria-label={playing ? t('pause') : `${t('play')} ${length}`} onClick={play}>
              <span className="full">{playing ? t('pause') : length}</span>
              <span className="short">{playing ? t('pause') : usesRecording(book) ? left : `≈ ${left}`}</span>
            </Button>
          </ReadingActions>
        </Controls>
      </RightPage>
    </Spread>
  )
}
