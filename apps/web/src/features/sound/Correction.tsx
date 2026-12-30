import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, dataStore, endOf, faceOf, getData, loadAround, resetTiming, run, setTiming, setVoice, stripLengths, timingChanges, useDataShallow } from '../../data/index.ts'
import { editSentenceDialog } from '../../dialogs.tsx'
import { clockTenths } from '../../engine/time.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, heroSurface, hideScrollbar, joinedRows, motion, radius, role, typeSize, wellColor } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, Pressable, Seal, Strip, toast, useToastOpen, useToastPlace } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { player, usePlayer } from '../player/index.ts'
import { useRecording } from './useRecording.ts'

const WIDE = '@media (min-width:900px) and (min-height:520px)'
const NARROW = '@media (max-width:700px)'
const Root = styled('section')({ position: 'absolute', inset: 0, zIndex: 12, display: 'flex', flexDirection: 'column', background: role('surface') })
const Head = styled('header')({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 76,
  padding: '12px 20px 12px 10px',
  [WIDE]: { paddingInline: '14px 28px' },
  '& > h2': { flex: 1, fontSize: typeSize.titleSmall, lineHeight: '28px', fontWeight: 500 },
  '& > h2 > small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant'), textWrap: 'pretty' },
  [NARROW]: { '& > .MuiButton-root': { width: 44, height: 44, padding: 0, fontSize: 0, gap: 0, '& > span': { margin: 0 } } },
})
const Tools = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: '4px 8px',
  flexWrap: 'wrap',
  padding: '0 16px 8px',
  '& > span': { fontVariantNumeric: 'tabular-nums', fontSize: typeSize.caption, color: role('on-surface-variant') },
  '& > button': { whiteSpace: 'normal', minHeight: 44, height: 'auto', paddingInline: 10 },
})
const Body = styled('div')({
  flex: 1,
  minHeight: 0,
  display: 'grid',
  gridTemplateRows: 'minmax(0,1fr)',
  '&[data-toast]': { marginBottom: 'calc(100px + env(safe-area-inset-bottom, 0px))' },
  [WIDE]: { gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.35fr)', gap: 24, padding: '0 24px', '&[data-toast]': { marginBottom: 0, '& > ul': { marginBottom: 'calc(84px + env(safe-area-inset-bottom, 0px))' } } },
})
/** 宽的屏幕：左边放大正在校对的这一句 */
const Now = styled('aside')({
  display: 'none',
  [WIDE]: {
    ...heroSurface,
    display: 'flex',
    flexDirection: 'column',
    gap: 28,
    padding: '36px 40px 40px',
    marginBottom: 24,
    borderRadius: radius.outer,
    overflow: 'hidden auto',
    ...hideScrollbar,
  },
  '& > .where': { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 500, '& > [lang]': ellipsis, '& > span:last-of-type': { flex: 'none' }, '& > button': { margin: '0 -10px 0 auto' } },
  '& > .text': { flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 24 },
  '& > .text > :first-of-type': { fontSize: 'clamp(24px,2.15vw,46px)', lineHeight: 1.85, fontWeight: 500, lineBreak: 'strict', '&:lang(en)': { lineHeight: 1.5 } },
  '& > .text > :not(:first-of-type)': { fontSize: 'clamp(17px,1.1vw,22px)', lineHeight: 1.75, opacity: 0.86 },
  '& > .strip': { '--strip-done': role('on-hero'), '--strip-rest': `color-mix(in srgb, ${role('on-hero')} 26%, transparent)` },
  '& > .actions': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
})
/** 窄的屏幕没有左边那块，点开看正在校对的这一句和译文 */
const Info = styled('details')({
  flexShrink: 0,
  maxHeight: '26dvh',
  overflow: 'auto',
  padding: '0 18px 4px',
  '& > summary': {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    cursor: 'pointer',
    listStyle: 'none',
    fontSize: typeSize.bodySmall,
    '&::-webkit-details-marker': { display: 'none' },
    '& > [lang]': ellipsis,
    '& > span:not([lang])': { flex: 'none', fontVariantNumeric: 'tabular-nums' },
    '& > svg': { flex: 'none', color: role('on-surface-variant'), transition: `transform .18s ${motion.ease}` },
  },
  '&[open] > summary > svg': { transform: 'rotate(180deg)' },
})
const List = styled('ul')({ overflow: 'hidden auto', scrollbarWidth: 'thin', padding: '0 12px 96px', alignContent: 'start', ...joinedRows(radius.inner, radius.joint), [WIDE]: { padding: '0 0 96px' } })
const Row = styled('li')({
  '& > .edit': { display: 'flex' },
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr) auto',
  alignItems: 'center',
  gap: '0 20px',
  padding: '8px 16px',
  background: role('paper'),
  '&[aria-current=true]': { background: role('primary-container') },
  '@media (hover: hover)': { '&:not([aria-current=true]):hover': { background: role('surface-container-low') }, '& > .edit:not(:focus-within)': { opacity: 0 }, '&:hover > .edit, &[aria-current=true] > .edit': { opacity: 1 } },
  [NARROW]: { gridTemplateColumns: 'minmax(0,1fr) auto', paddingInline: 16, gap: '0 4px', '& > .text': { gridColumn: '1/-1' }, '& > .time': { order: 2, margin: '8px 0 0', justifySelf: 'start' }, '& > .edit': { order: 3, alignSelf: 'end' } },
})
/** 整行已经会变色，字自己不再盖一层 */
const Text = styled(Pressable)({ backgroundImage: 'none', fontSize: typeSize.subtitleLarge, lineHeight: 1.75, fontWeight: 500, padding: '8px 0', minHeight: 44, borderRadius: radius.small })
const Stepper = styled('span')({
  display: 'inline-flex',
  alignItems: 'center',
  flex: 'none',
  height: 44,
  borderRadius: corner.pill,
  background: wellColor,
  color: role('on-surface'),
  '--icon-fg': 'currentColor',
  // “约 0:12.2”也放得下，每一行的 − 和 + 才对得齐
  '& > time': { minWidth: 84, maxWidth: 96, overflowWrap: 'anywhere', textAlign: 'center', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  '& > button': { fontSize: typeSize.titleSmall, fontWeight: 400, '&::after': { inset: 0 } },
  '[aria-current=true] > &': { background: role('paper') },
  '&[data-large]': { height: 52, borderRadius: corner.surfaceLarge, background: role('hero-2'), color: role('on-hero'), '& > time': { fontSize: typeSize.bodyLarge, minWidth: 92 }, '& > button': { width: 52, height: 52, fontSize: typeSize.titleLarge } },
})
const NUDGE = 0.2
const GAP = 0.1

/** 逐句校对：点一句试听，听着不对就把开始时间往前往后挪一点 */
export function Correction({ book, at, onClose, backLabel }: { book: Book; at: number; onClose(): void; backLabel?: string }) {
  const { t } = useTranslation(['sound', 'common'])
  const [line, setLine] = useState(Math.max(0, at))
  const { playing, index } = usePlayer((s) => ({ playing: s.playing && s.bookId === book.id, index: s.index }))
  const { copy } = useRecording(book)
  const list = useRef<HTMLUListElement>(null)
  const wide = useMediaQuery(WIDE)
  const time = book.recording
  // 只列这一章的
  const chapter = book.chapterAt(line)
  const first = chapter?.from ?? 0
  // 校对覆盖导航和阅读底栏，撤销放在为它留出的区域。宽的屏幕放在右边列表的中间，不盖住左边的按钮，画面也不用让位
  useToastPlace(wide ? 'page' : 'reader-panel', wide ? Math.round(innerWidth - 24 - ((innerWidth - 72) * 1.35) / 2.35 / 2) : undefined)
  const message = useToastOpen()
  const changes = useDataShallow((s) => (time ? timingChanges(s.records, book.id, time.audio.id) : []))
  useEffect(() => chapter && dataStore.pin(book.id, chapter.id), [book.id, chapter])
  useEffect(
    () => () => {
      const state = player.getState()
      if (state.playing && state.one && state.bookId === book.id) player.stop()
    },
    [book.id],
  )
  // 校对的是录音，先切回录音的声音
  useEffect(() => {
    if (book.recording && book.record.voice !== 'recording') run(setVoice({ bookId: book.id, voice: 'recording' }))
  }, [book])
  useEffect(() => {
    if (playing) setLine(index)
  }, [playing, index])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在刚打开时放到中间
  useLayoutEffect(() => center(list.current, line - first, true), [])
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const fit = () => center(el, line - first, false)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [line, first])
  const now = Math.min(line, book.sentences.length - 1)
  const s = book.sentences[now]
  if (!time || !s) return null
  const rows = book.sentences.slice(first, first + (chapter?.count ?? 0)).filter((x) => x !== undefined)
  const hear = (i: number) => {
    setLine(i)
    player.playBook(book.id, i, { one: true, correction: true })
  }
  const select = (i: number) => {
    if (playing) player.stop()
    setLine(i)
  }
  const changed = changes.some((edit) => edit.sentenceId === s.id)
  const shift = time.shifts?.get(s.id) ?? 0
  const missing = time.timed.findIndex((timed, i) => !timed && i > now)
  const next = missing >= 0 ? missing : time.timed.findIndex((timed, i) => !timed && i !== now)
  const visit = () => {
    const target = book.chapterAt(next)
    if (!target) return
    void background(
      async () => {
        if (!book.sentences[next]) await loadAround(book.id, target.index)
        if (getData().library.book(book.id)?.sentences[next] && list.current) select(next)
      },
      { area: 'reader', level: 'error', code: 'reader.chapter', visible: true },
    )
  }
  const reset = (sentenceId?: string) => {
    select(now)
    const back = run(resetTiming({ bookId: book.id, audioId: time.audio.id, ...(sentenceId && { sentenceId }) }))
    toast(t('resetDone'), { label: t('common:action.undo'), run: back })
  }
  const nudge = (i: number, by: number) => {
    const x = book.sentences[i]
    if (!x) return
    select(i)
    // 第一句前面没有别的，可以一直提到录音开头
    const least = i > 0 ? (time.starts[i - 1] ?? 0) + GAP : 0
    const start = Math.max(least, Math.min(endOf(time, i) - GAP, (time.starts[i] ?? 0) + by))
    const rounded = Math.round(start * 100) / 100
    if (rounded === time.starts[i] || least > endOf(time, i) - GAP) return
    run(setTiming({ bookId: book.id, sentenceId: x.id, start: rounded }))
    if (playing) hear(i)
  }
  const stepper = (i: number, large = false) => (
    <Stepper className="time" data-large={large ? '' : undefined}>
      <IconButton testId={ids.sound.earlier} size="medium" glyph="−" label={t('earlier', { n: i + 1 })} onClick={() => nudge(i, -NUDGE)} />
      <time>{time.timed[i] && (!chapter || !time.rough[chapter.index] || time.shifts?.has(book.ids[i] ?? '')) ? clockTenths(time.starts[i] ?? 0) : t('about', { time: clockTenths(time.starts[i] ?? 0) })}</time>
      <IconButton testId={ids.sound.later} size="medium" glyph="+" label={t('later', { n: i + 1 })} onClick={() => nudge(i, NUDGE)} />
    </Stepper>
  )
  const edit = (i: number, id: string) => (
    <IconButton
      testId={ids.sound.lineEdit}
      size="medium"
      icon="edit"
      iconSize={20}
      label={t('editSentence', { n: i + 1 })}
      hint={t('editHint')}
      onClick={() => {
        select(i)
        editSentenceDialog.open({ bookId: book.id, sentenceId: id })
      }}
    />
  )
  const trying = playing && index === now
  return (
    <Root aria-label={t('correct')} data-testid={ids.sound.correction}>
      <Head>
        <IconButton testId={ids.sound.correctionBack} size="medium" icon="back" label={backLabel ?? t('backToReading')} onClick={onClose} />
        <h2>
          {t('correct')}
          <small>{t(chapter && time.rough[chapter.index] ? 'correctHintEstimated' : time.timed.every(Boolean) ? 'correctHint' : 'correctHintPartly')}</small>
        </h2>
        <Button testId={ids.sound.correctionCopy} variant="tonal" icon="copy" aria-label={t('copyLrc')} onClick={copy}>
          {t('copyLrcShort')}
        </Button>
      </Head>
      {(changes.length > 0 || next >= 0) && (
        <Tools>
          {changed && (
            <span role="status" data-testid={ids.sound.correctionShift}>
              {t('shift', { n: now + 1, seconds: `${shift > 0 ? '+' : ''}${shift.toFixed(1)}` })}
            </span>
          )}
          {changed && (
            <Button testId={ids.sound.resetLine} onClick={() => reset(s.id)}>
              {t('resetLine')}
            </Button>
          )}
          {next >= 0 && (
            <Button testId={ids.sound.nextMissing} onClick={visit}>
              {t('nextMissing', { n: next + 1 })}
            </Button>
          )}
          {changes.length > 0 && (
            <Button testId={ids.sound.correctionReset} variant="tonal" onClick={() => reset()}>
              {t('resetBook', { count: changes.length })}
            </Button>
          )}
        </Tools>
      )}
      {!wide && (
        <Info>
          <summary data-testid={ids.sound.lineInfo}>
            <BookText lang={book.lang}>{book.title}</BookText>
            <span>· {t('common:sentenceOf', { n: now + 1, total: book.sentences.length })}</span>
            <Icon name="chevronDown" size={18} />
          </summary>
          <BookText as="p" lang={book.lang}>
            <InlineText place={{ book, index: s.index }} text={s.text} />
          </BookText>
          {s.translation && (
            <p style={{ color: role('on-surface-variant'), marginBlock: 10 }}>
              <InlineText place={{ book, index: s.index }} text={s.translation} translated />
            </p>
          )}
        </Info>
      )}
      <Body data-toast={message ? '' : undefined}>
        <Now>
          <div className="where">
            <Seal face={faceOf(book)} size={32} />
            <BookText lang={book.lang}>{book.title}</BookText>
            <span>{t('common:sentenceOf', { n: now + 1, total: book.sentences.length })}</span>
            {edit(now, s.id)}
          </div>
          <div className="text">
            <BookText as="p" lang={book.lang}>
              <InlineText place={{ book, index: s.index }} text={s.text} />
            </BookText>
            {s.translation && (
              <p>
                <InlineText place={{ book, index: s.index }} text={s.translation} translated />
              </p>
            )}
          </div>
          <Strip className="strip" lengths={stripLengths(book)} at={now} />
          <div className="actions">
            <Button testId={ids.sound.correctionTry} variant="accent" size="large" icon={trying ? 'pause' : 'play'} onClick={() => (trying ? player.stop() : hear(now))}>
              {trying ? t('stop') : t('try')}
            </Button>
            {stepper(now, true)}
          </div>
        </Now>
        <List ref={list}>
          {rows.map((x) => (
            <Row key={x.id} data-testid={ids.sound.line} data-id={x.id} aria-current={x.index === now}>
              {stepper(x.index)}
              <BookText as={Text} className="text" lang={book.lang} data-testid={ids.sound.lineText} data-id={x.id} onClick={() => hear(x.index)}>
                <InlineText place={{ book, index: x.index }} text={x.text} />
              </BookText>
              <span className="edit">
                {!wide && <IconButton testId={ids.sound.lineTry} size="medium" icon={playing && index === x.index ? 'pause' : 'play'} iconSize={20} label={t('tryLine', { n: x.index + 1 })} onClick={() => (playing && index === x.index ? player.stop() : hear(x.index))} />}
                {edit(x.index, x.id)}
              </span>
            </Row>
          ))}
        </List>
      </Body>
    </Root>
  )
}
/** 正在校对的那一行一直看得见 */
function center(list: HTMLElement | null, index: number, middle: boolean) {
  const row = list?.children[index]?.getBoundingClientRect()
  const box = list?.getBoundingClientRect()
  if (!list || !row || !box) return
  if (row.height > box.height - 64) list.scrollTop += row.bottom - box.bottom
  else if (middle) list.scrollTop += row.top - box.top - (box.height - row.height) / 2
  else if (row.bottom > box.bottom - 64) list.scrollTop += row.bottom - box.bottom + 64
  else if (row.top < box.top + 64) list.scrollTop += row.top - box.top - 64
}
