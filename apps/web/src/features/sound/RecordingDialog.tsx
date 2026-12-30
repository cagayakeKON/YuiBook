import { styled } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create, useStore } from 'zustand'
import { type Book, firstRecordingHint, getData, loadAround, positionOf, useData } from '../../data/index.ts'
import type { LyricReport } from '../../engine/align/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { keyStatus } from '../../engine/openrouter/index.ts'
import { clock } from '../../engine/time.ts'
import { attempt, background } from '../../errors.ts'
import { isReading } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { ellipsis, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, closeToast, Dialog, FullPageDialog, Icon, IconButton, type IconName, toast } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { isPlaying, player } from '../player/index.ts'
import { openSettings } from '../settings/index.ts'
import { canOfferAlignment, hasServiceKey, openAlign } from './AlignDialog.tsx'
import { Correction } from './Correction.tsx'
import { RecordingActions } from './SoundPanel.tsx'
import { chooseLyrics, chooseSound, clearLyrics, closeRecording, compare, confirmRecording, isPrepared, openRecording, requestCorrection, useRecordingForm } from './store.ts'
import { useRecording } from './useRecording.ts'

const Files = styled('div')({ display: 'grid', gap: 8, marginTop: 20 })
const FileRow = styled('div')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: '24px minmax(0,1fr) auto',
  alignItems: 'center',
  gap: '4px 16px',
  minHeight: 76,
  padding: '12px 12px 12px 18px',
  borderRadius: radius.field,
  background: role('surface-container'),
  '& > svg': { color: role('on-surface-variant') },
  '& > div > b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere', '&[data-file]': ellipsis },
  '& > div > small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums', textWrap: 'pretty' },
  '& > span': { display: 'flex', alignItems: 'center', gap: 4 },
  [theme.breakpoints.down(420)]: { gridTemplateColumns: 'minmax(0,1fr) auto', paddingLeft: 14, '& > svg': { display: 'none' } },
}))
const Status = styled('div')({ margin: '16px 0 0', fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), textWrap: 'pretty', '&[data-look=error]': { color: role('error') } })
const Bad = styled('ol')({
  marginTop: 10,
  maxHeight: 'min(30vh,240px)',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  padding: '8px 18px',
  borderRadius: radius.field,
  background: role('surface-container'),
  color: role('on-surface'),
  '& > li': { padding: '8px 0', fontSize: typeSize.body, lineHeight: '24px' },
  '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
/** 最多列出这么多行，再多也看不过来 */
const SHOWN = 30

/** 书架里的书不一定是正在预览、播放或上次阅读的那一本。 */
const useShelfAudio = create<{ bookId: string; review?: number } | null>(() => null)
const closeShelfAudio = () => useShelfAudio.setState(null, true)
export function openShelfRecording(book: Book) {
  closeToast()
  if (book.recording) useShelfAudio.setState({ bookId: book.id }, true)
  else openRecording(book.id)
}

/** 从文件管理器连续打开同一本书的录音和歌词时，保留上一份尚未确认的选择。 */
export function openRecordingFile(bookId: string, file: File) {
  closeToast()
  closeShelfAudio()
  const form = useRecordingForm.getState()
  if (form.open && form.bookId === bookId) {
    if (/\.lrc$/i.test(file.name)) void chooseLyrics(file)
    else void chooseSound(file)
  } else openRecording(bookId, [file])
}

const Options = styled('div')({
  marginTop: 16,
  fontSize: typeSize.bodySmall,
  '& > p': { padding: '12px', marginBottom: 12, borderRadius: radius.field, background: role('surface-container'), overflowWrap: 'anywhere' },
  '& small': { display: 'block', color: role('on-surface-variant'), fontSize: typeSize.captionSmall },
})

function ShelfAudio({ bookId, review }: { bookId: string; review?: number }) {
  const { t } = useTranslation(['sound', 'shelf', 'common'])
  const book = useData((s) => s.library.book(bookId))
  const at = useData((s) => (book ? Math.max(0, positionOf(s, book)) : 0))
  const recording = book?.recording
  const chapter = review === undefined ? undefined : book?.chapterAt(review)
  const ready = review !== undefined && !!book?.sentences[review]
  useEffect(() => {
    if (!recording || (review !== undefined && !chapter)) return closeShelfAudio()
    if (!chapter || ready) return
    let active = true
    void attempt(() => loadAround(bookId, chapter.index), { area: 'reader', level: 'error', code: 'reader.chapter', visible: true }).then((result) => {
      if (active && !result.ok) closeShelfAudio()
    })
    return () => {
      active = false
    }
  }, [bookId, recording, review, chapter, ready])
  if (!book || !recording) return null
  if (review !== undefined) {
    const back = () => {
      if (isPlaying(bookId)) player.stop()
      closeShelfAudio()
    }
    return (
      <FullPageDialog testId={ids.sound.correctionDialog} label={t('correct')} onClose={back}>
        {ready ? (
          <Correction book={book} at={review} onClose={back} backLabel={t('common:action.back')} />
        ) : (
          <div style={{ margin: 'auto' }}>
            <progress aria-label={t('correct')} />
            <Button testId={ids.sound.correctionBack} onClick={back}>
              {t('common:action.back')}
            </Button>
          </div>
        )}
      </FullPageDialog>
    )
  }
  return (
    <Dialog testId={ids.sound.dialog} open title={t('shelf:menu.audioSettings')} description={<BookText lang={book.lang}>{book.title}</BookText>} closeId={ids.sound.dialogCancel} onClose={closeShelfAudio}>
      <Options>
        <p>
          {recording.audio.name}
          <small>{t('fileTotal', { time: clock(recording.duration) })}</small>
        </p>
        <RecordingActions book={book} onLeave={closeShelfAudio} onCorrect={() => useShelfAudio.setState({ bookId, review: at }, true)} />
      </Options>
    </Dialog>
  )
}

/** 选录音，歌词可有可无。选了歌词就马上和原文比，对不上时说得出是哪几行 */
export function RecordingDialog() {
  const { t } = useTranslation(['sound', 'shelf'])
  useEffect(
    () =>
      player.onRecordingStarted((bookId, audioId) => {
        const current = () => {
          const book = getData().library.book(bookId)
          const form = useRecordingForm.getState()
          if (!book || (form.open && form.bookId === bookId) || !canOfferAlignment(book, audioId)) return
          return book
        }
        if (!current() || !firstRecordingHint(bookId, audioId)) return
        toast(t('align.reminder'), {
          label: t('shelf:menu.audioSettings'),
          passing: true,
          aside: true,
          run: () => {
            const book = current()
            if (book) openShelfRecording(book)
          },
        })
      }),
    [t],
  )
  const shelf = useShelfAudio()
  const bookId = useRecordingForm((s) => s.bookId)
  const book = useData((s) => s.library.book(bookId))
  if (shelf) return <ShelfAudio {...shelf} />
  return book ? <Form book={book} /> : null
}
function Form({ book }: { book: Book }) {
  const { t } = useTranslation(['sound', 'common'])
  const { open, step, sound, lyrics, report, message } = useRecordingForm()
  const key = useStore(deepgram.connection, keyStatus)
  const audioOnly = !!sound && !lyrics
  const offer = audioOnly && !!book.lang.hearing && hasServiceKey(key)
  const { undoable } = useRecording(book)
  const soundInput = useRef<HTMLInputElement>(null)
  const lyricsInput = useRef<HTMLInputElement>(null)
  const old = book.recording && book.record.audio
  const status = useRef<HTMLDivElement>(null)
  const starts = report?.ok?.starts
  const gaps = starts ? book.ids.flatMap((id, index) => (id in starts || id.replace(/\.\d+$/, '') in starts ? [] : [index])) : []
  const first = gaps[0]
  const chapter = first === undefined ? null : book.chapterAt(first)
  const example = first === undefined ? undefined : book.sentences[first]
  useEffect(() => {
    if (!open || !chapter || example) return
    void background(() => loadAround(book.id, chapter.index), { area: 'reader', level: 'error', code: 'reader.chapter', visible: true })
  }, [open, chapter, example, book.id])
  useEffect(() => {
    if (open && (message || report || (audioOnly && step === 'idle'))) status.current?.scrollIntoView({ block: 'nearest' })
  }, [open, message, report, audioOnly, step])
  const prepared = isPrepared(book)
  // 书做好了，等着的歌词就接着比
  useEffect(() => {
    if (prepared && useRecordingForm.getState().message?.code === 'preparing') void compare()
  }, [prepared])
  // 比得快时不闪一下
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (step === 'idle') return setSlow(false)
    const id = setTimeout(setSlow, 200, true)
    return () => clearTimeout(id)
  }, [step])
  const submit = async (fix = false) => {
    const undo = await confirmRecording()
    if (undo) {
      toast(t(audioOnly ? 'align.skipped' : old ? 'changed' : 'attached'), undoable(undo))
      const saved = getData().library.book(book.id)
      if (audioOnly && saved && hasServiceKey(keyStatus(deepgram.connection.getState()))) openAlign(saved, true)
      if (fix && first !== undefined) {
        if (isReading(location.pathname)) requestCorrection(book.id, first)
        else useShelfAudio.setState({ bookId: book.id, review: first }, true)
      }
    }
  }
  const ready = step === 'idle' && (lyrics ? !!report?.ok : true) && !!(sound || (lyrics && old))
  const failed = message !== null || !!report?.problem
  function audioHint() {
    if (!book.lang.hearing) return t('form.lyricsOnly')
    if (key === 'checking') return t('form.checkingKey')
    if (offer) return t('form.autoAlign')
    return (
      <>
        <p>{t('form.guess')}</p>
        <Button testId={ids.sound.setup} variant="tonal" onClick={() => openSettings('keys', closeRecording)} sx={{ mt: 2 }}>
          {t('form.setup')}
        </Button>
      </>
    )
  }
  return (
    <Dialog
      testId={ids.sound.dialog}
      open={open}
      title={t(old ? 'form.change' : 'form.title')}
      description={<BookText lang={book.lang}>{book.title}</BookText>}
      onClose={closeRecording}
      onSubmit={() => void submit()}
      actions={
        <>
          <Button testId={ids.sound.dialogCancel} onClick={closeRecording} disabled={step === 'saving'}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.sound.dialogSubmit} variant="filled" type="submit" disabled={!ready}>
            {t(step === 'saving' ? 'form.saving' : offer ? 'form.review' : 'form.submit')}
          </Button>
        </>
      }
    >
      <Files>
        <Row icon="audio" file={!!(sound || old)} name={sound?.file.name ?? old?.name ?? t('form.sound')} detail={sound ? t('form.file', { duration: clock(sound.duration), size: Math.max(1, Math.round(sound.file.size / 1e6)) }) : old ? t('form.keep', { duration: clock(old.duration) }) : t('form.soundHint')}>
          <Button testId={ids.sound.pickSound} variant={sound || old ? 'text' : 'tonal'} disabled={step === 'saving'} onClick={() => soundInput.current?.click()}>
            {t(sound || old ? 'form.again' : 'form.pick')}
          </Button>
        </Row>
        <Row icon="list" file={!!lyrics} name={lyrics?.name ?? t('form.lyrics')} detail={lyrics ? (report?.ok ? t('form.lines', { count: report.ok.lines }) : '') : t('form.lyricsHint')}>
          <Button testId={ids.sound.pickLyrics} variant={lyrics ? 'text' : 'tonal'} disabled={step === 'saving'} onClick={() => lyricsInput.current?.click()}>
            {t(lyrics ? 'form.again' : 'form.pick')}
          </Button>
          {lyrics && <IconButton testId={ids.sound.clearLyrics} size="medium" icon="close" label={t('form.clear')} disabled={step === 'saving'} onClick={clearLyrics} />}
        </Row>
      </Files>
      <Status ref={status} role={failed ? 'alert' : 'status'} data-testid={ids.sound.dialogStatus} data-state={failed ? 'error' : step === 'idle' ? 'ready' : 'loading'} data-look={failed ? 'error' : undefined}>
        {message ? t(`form.problem.${message.code}`, message.code === 'space' ? { size: message.size } : {}) : step !== 'idle' ? slow && t(`form.${step}`) : report ? <Report report={report} book={book} missing={gaps.length} /> : audioOnly && audioHint()}
        {first !== undefined && step === 'idle' && !failed && (
          <>
            <p>
              {t('form.firstMissing', { n: first + 1 })}{' '}
              {example && (
                <BookText lang={book.lang}>
                  <InlineText place={{ book, index: example.index }} text={example.text} />
                </BookText>
              )}
            </p>
            <Button testId={ids.sound.fixMissing} variant="tonal" disabled={!ready || !example} onClick={() => void submit(true)} sx={{ mt: 3, minHeight: 44, height: 'auto', whiteSpace: 'normal' }}>
              {t('form.fix', { n: first + 1 })}
            </Button>
          </>
        )}
      </Status>
      {report?.problem?.code === 'lines' && (
        <Bad data-testid={ids.sound.badLines}>
          {report.problem.lines.slice(0, SHOWN).map((l) => (
            <li key={l.n}>
              <BookText lang={book.lang}>{l.text}</BookText>
              <small>{t(`form.why.${l.why}`, { n: l.n })}</small>
            </li>
          ))}
          {report.problem.lines.length > SHOWN && <li>{t('form.more', { count: report.problem.lines.length - SHOWN })}</li>}
        </Bad>
      )}
      <Picker input={soundInput} testId={ids.sound.file} accept="audio/*,.mp3,.m4a,.m4b,.wav,.ogg" onPick={chooseSound} />
      {/* 不限定种类：iPad 不认识 .lrc，写了反而选不了 */}
      <Picker input={lyricsInput} testId={ids.sound.lyricsFile} onPick={chooseLyrics} />
    </Dialog>
  )
}

function Row({ icon, file, name, detail, children }: { icon: IconName; file: boolean; name: string; detail: string; children: React.ReactNode }) {
  return (
    <FileRow>
      <Icon name={icon} />
      <div>
        <b data-file={file ? '' : undefined} title={name}>
          {name}
        </b>
        {detail && <small>{detail}</small>}
      </div>
      <span>{children}</span>
    </FileRow>
  )
}
function Picker({ input, testId, accept, onPick }: { input: React.RefObject<HTMLInputElement | null>; testId: string; accept?: string; onPick(file: File): Promise<void> }) {
  return (
    <input
      ref={input}
      type="file"
      hidden
      {...(accept ? { accept } : {})}
      data-testid={testId}
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void onPick(file)
      }}
    />
  )
}
function Report({ report, book, missing }: { report: LyricReport; book: Book; missing: number }) {
  const { t } = useTranslation('sound')
  const { ok, problem } = report
  if (problem) {
    if (problem.code === 'longer') return t('form.problem.longer', { lyrics: clock(problem.lyrics), recording: clock(problem.recording) })
    if (problem.code === 'lines') return t('form.problem.lines', { count: problem.lines.length })
    return t(`form.problem.${problem.code}`)
  }
  const { places, lines } = ok.pictures
  return (
    <>
      {t(missing ? 'form.partial' : 'form.matched', { count: book.ids.length - missing, total: book.ids.length, missing })}
      {places > 0 && t('form.pictures', { places, count: lines })}
    </>
  )
}
