import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, type Chapter, RATES, type Recording, run, setVoice, useSettings, usesRecording } from '../../data/index.ts'
import { alignJob } from '../../engine/align/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { spokenIn, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { onVoices, voiceName } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Floating, Icon, IconButton, type IconName, Pressable, RadioGroup, RadioOption, Segmented, Switch, useToastOpen } from '../../ui/index.ts'
import { useCloudBook } from '../cloud/index.ts'
import { openVoices, player, setGap, setLoop, setRate, useSpeechOn, useSpoken, useVoiceLabel } from '../player/index.ts'
import { openPrepare } from '../prepare/index.ts'
import { openSettings } from '../settings/index.ts'
import { AlignRow, chaptersAligned } from './AlignRow.tsx'
import { openRecording } from './store.ts'
import { useRecording } from './useRecording.ts'

const Root = styled(Floating)({
  right: 'calc(var(--panel) + 14px)',
  bottom: 100,
  width: 'min(400px,calc(100vw - var(--panel) - 28px))',
  maxHeight: 'calc(100dvh - 112px)',
  overflow: 'auto',
  scrollPaddingBlock: '54px 12px',
  borderRadius: corner.surface,
  padding: 10,
  fontSize: typeSize.bodySmall,
  lineHeight: 1.65,
  // 下面还有东西时，底边有一道影子；到底了就没有
  background: `linear-gradient(transparent, ${role('paper')} 70%) 0 100%/100% 44px no-repeat local, linear-gradient(transparent, light-dark(#00000024,#0009)) 0 100%/100% 18px no-repeat scroll, ${role('paper')}`,
  '&[data-tall]': {
    '--sound-edge': 'calc(var(--toast-base,116px) + env(safe-area-inset-bottom,0px))',
    right: 12,
    width: 'min(400px,calc(100vw - 24px))',
    bottom: 'var(--sound-edge)',
    maxHeight: 'calc(100dvh - var(--sound-edge) - 12px)',
  },
  '&[data-toast]': {
    '--sound-bottom': 'calc(var(--toast-base,104px) + var(--toast-lift,0px) + 84px + env(safe-area-inset-bottom,0px))',
    bottom: 'max(100px,var(--sound-bottom))',
    maxHeight: 'calc(100dvh - max(100px,var(--sound-bottom)) - 12px)',
  },
  overflowWrap: 'anywhere',
  '& > header': { position: 'sticky', top: -10, zIndex: 1, margin: '-10px 0 0', background: role('paper'), display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingLeft: 12 },
  '& h2': { fontWeight: 500, fontSize: typeSize.titleSmall },
  '& h3': { margin: '8px 12px 4px', fontWeight: 500, fontSize: typeSize.caption, color: role('primary') },
  '& hr': { border: 0, borderTop: `1px solid ${role('outline-variant')}`, margin: '8px 12px' },
  '& small': { display: 'block', fontSize: typeSize.captionSmall, color: role('on-surface-variant'), textWrap: 'pretty' },
})
const Row = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 52,
  padding: '0 12px',
  borderRadius: radius.field,
  fontSize: 'inherit',
  // 图标连边占 24，和单选的圆圈一样宽，字都从同一条线开始
  '& > svg': { width: 22, height: 22, margin: '0 1px', color: role('on-surface-variant') },
  '&[data-danger], &[data-danger] > svg': { color: role('error') },
})
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', minHeight: 52, padding: '0 12px', '& .MuiToggleButton-root': { minWidth: 44, padding: '0 7px' } })

function Action({ testId, icon, label, hint, danger, onClick }: { testId: string; icon: IconName; label: string; hint?: string; danger?: boolean; onClick(): void }) {
  return (
    <Row data-testid={testId} data-danger={danger ? '' : undefined} onClick={onClick}>
      <Icon name={icon} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </Row>
  )
}

/** 听哪种声音，管理录音。brief：播放条上已经有速度、循环、跟读，这里就不再写。校对画面由阅读页打开 */
export function SoundPanel({ book, chapter, tall, brief, rateOnBar, onLeave, onCorrect }: { book: Book; chapter: Chapter; tall: boolean; brief: boolean; rateOnBar?: boolean; onLeave(): void; onCorrect(): void }) {
  const { t } = useTranslation(['sound', 'common'])
  const { rate, loop, gap } = useSettings()
  const message = useToastOpen()
  const [, refresh] = useState(0)
  useEffect(() => onVoices(() => refresh((n) => n + 1)), [])
  const { remove, copy, save } = useRecording(book)
  const { recording } = book
  const away = useCloudBook(book)
  const job = useStore(queue.jobs, (jobs) => jobs[alignJob(book.id)])
  const speech = useSpeechOn()
  const voice = voiceOf(book)
  const voiceLabel = useVoiceLabel()
  const said = spokenIn(book, chapter, useSpoken(book.id, voice))
  const aloud = !usesRecording(book)
  /** 要打开别的窗口：先把这一块收起来，不留在后面 */
  const leaving = (open: () => void) => () => {
    onLeave()
    open()
  }
  const pick = leaving(() => openRecording(book.id))
  const about = (r: Recording) => {
    const duration = t('fileTotal', { time: clock(r.duration) })
    if (job && job.state !== 'done') return duration
    const { count: done, total } = chaptersAligned(r, book)
    if (!done) return t('estimated', { duration })
    if (done < total) return t('partlyRough', { duration, count: done, total })
    const count = r.timed.filter(Boolean).length
    return count === r.timed.length ? t('aligned', { duration, count }) : t('partly', { duration, count, total: r.timed.length })
  }
  const choose = (voice: 'recording' | 'ai') => {
    run(setVoice({ bookId: book.id, voice }))
    player.refresh({ restart: true })
  }
  const option = (value: 'recording' | 'ai', title: string, detail: ReactNode) => (
    <RadioOption testId={ids.sound.voice} value={value}>
      {title}
      <small>{detail}</small>
    </RadioOption>
  )
  return (
    <Root role="dialog" aria-label={t('panel')} data-testid={ids.sound.panel} data-tall={tall ? '' : undefined} data-toast={message ? '' : undefined}>
      <header>
        <h2>{t('panel')}</h2>
        <IconButton testId={ids.sound.panelClose} size="medium" icon="close" label={t('common:action.close')} onClick={onLeave} />
      </header>
      <h3>{t('source')}</h3>
      <RadioGroup label={t('source')} value={aloud ? 'ai' : 'recording'} onChange={choose}>
        {recording ? (
          option(
            'recording',
            t('recording'),
            <>
              <b>{recording.audio.name}</b>
              {about(recording)}
            </>,
          )
        ) : (
          <Action testId={ids.sound.upload} icon="plus" label={t('upload')} hint={t('uploadHint')} onClick={pick} />
        )}
        {speech === 'on' ? option('ai', t('ai'), said ? t('spoken', { count: said, total: chapter.count }) : t('aiHint')) : option('ai', t('system'), voiceName(book.lang.code) ?? t('noVoice'))}
      </RadioGroup>
      {recording && <AlignRow book={book} recording={recording} onOpen={onLeave} />}
      {away && !aloud && <Action testId={ids.sound.download} icon={away.state === 'going' ? 'pause' : 'download'} label={away.state === 'away' ? t('download', { size: away.total }) : away.text} {...(away.state === 'away' && { hint: t('downloadHint') })} onClick={away.act} />}
      {speech !== 'on' ? (
        <Action testId={ids.sound.speechSetup} icon="spark" label={t('useAi')} hint={t(speech === 'key' ? 'useAiKey' : 'useAiModel')} onClick={leaving(() => openSettings(speech === 'key' ? 'keys' : 'models'))} />
      ) : (
        aloud && (
          <>
            <Action testId={ids.sound.voicePick} icon="speak" label={t('voice')} hint={voiceLabel(voice)} onClick={leaving(() => openVoices(book.id))} />
            <Action testId={ids.sound.speechChapter} icon={said >= chapter.count ? 'check' : 'audio'} label={t('chapter.title')} hint={t(said >= chapter.count ? 'chapter.readyDetail' : 'chapter.ahead')} onClick={leaving(() => openPrepare({ bookId: book.id, chapterId: chapter.id, kind: 'speech' }))} />
          </>
        )
      )}
      {!brief && (
        <>
          <hr />
          <h3>{t('playback')}</h3>
          {!rateOnBar && (
            <Line>
              {t('rate')}
              <Segmented testId={ids.sound.rateOption} label={t('rate')} value={rate} options={RATES.map((r) => ({ value: r, label: r }))} onChange={setRate} />
            </Line>
          )}
          <Line>
            {t('loop')}
            <Switch testId={ids.sound.loopSwitch} label={t('loop')} checked={loop} onChange={setLoop} />
          </Line>
          <Line>
            {t('gap')}
            <Switch testId={ids.sound.gapSwitch} label={t('gap')} checked={gap} onChange={setGap} />
          </Line>
        </>
      )}
      {recording && (
        <>
          <hr />
          <h3>{t('manage')}</h3>
          <Action testId={ids.sound.correct} icon="edit" label={t('correct')} onClick={onCorrect} />
          <Action testId={ids.sound.save} icon="save" label={t('saveLrc')} onClick={save} />
          <Action testId={ids.sound.copy} icon="copy" label={t('copyLrc')} onClick={copy} />
          <Action testId={ids.sound.replace} icon="swap" label={t('replace')} onClick={pick} />
          <Action testId={ids.sound.remove} icon="delete" danger label={t('remove')} onClick={remove} />
        </>
      )}
    </Root>
  )
}
