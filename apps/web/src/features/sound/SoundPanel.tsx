import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, type Chapter, RATES, type Recording, run, setBackgroundPlayback, setSettings, setVoice, type Tap, useBackgroundPlayback, useSettings, usesRecording } from '../../data/index.ts'
import { alignable, alignJob } from '../../engine/align/index.ts'
import { BAR_MAX } from '../../engine/layout.ts'
import { queue } from '../../engine/queue/index.ts'
import { spokenIn, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Floating, Icon, IconButton, type IconName, Pressable, RadioGroup, RadioOption, Segmented, Switch, useToastOpen } from '../../ui/index.ts'
import { useCloudBook } from '../cloud/index.ts'
import { openVoices, player, setGap, setLoop, setRate, useSpeechOn, useSpoken, useVoiceLabel } from '../player/index.ts'
import { openPrepare } from '../prepare/index.ts'
import { openSettings, phoneSettings } from '../settings/index.ts'
import { AlignRow, chaptersAligned } from './AlignRow.tsx'
import { openRecording } from './store.ts'
import { useRecording } from './useRecording.ts'

const Root = styled(Floating)({
  // 播放条很宽时缩在中间，这里跟着它的右边
  right: `calc(var(--panel) + max(14px,(100vw - var(--panel) - ${BAR_MAX}px) / 2))`,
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
  '& hr': { border: 0, borderTop: `1px solid ${role('outline-variant')}`, margin: '10px 12px 12px' },
  // 录音的文件名常常很长，整个写出来
  '& label small > b': { fontWeight: 500, whiteSpace: 'normal', overflow: 'visible', overflowWrap: 'anywhere' },
  '& small': { display: 'block', fontSize: typeSize.captionSmall, color: role('on-surface-variant'), textWrap: 'pretty' },
})
const Row = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 52,
  padding: '8px 12px',
  borderRadius: radius.field,
  fontSize: 'inherit',
  lineHeight: 1.4,
  // 图标连边占 24，和单选的圆圈一样宽，字都从同一条线开始
  '& > svg': { width: 22, height: 22, margin: '0 1px', color: role('on-surface-variant') },
  '&[data-danger]': { marginTop: 8, '&, & > svg': { color: role('error') } },
})
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', minHeight: 48, padding: '0 12px', '& .MuiToggleButton-root': { minWidth: 44, padding: '0 7px' } })
/** 与下面四档倍速的分段按钮两端对齐。 */
const RangeLine = styled(Line)({ marginBottom: 4, '& > .MuiToggleButtonGroup-root': { minWidth: 'min(190px, 100%)' } })
/** 名字长了自己折行，开关一直在右边 */
const SwitchLine = styled(Line)({ flexWrap: 'nowrap', gap: 12, paddingBlock: 4, lineHeight: 1.4, '& > :last-child': { flex: 'none' } })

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

/** 声音面板和阅读设置共用。旧版 quiet 沿用点句朗读的单句回退。 */
export function TapRange() {
  const { t } = useTranslation('reader')
  const tap = useSettings((s) => s.tap)
  return (
    <Segmented<Tap>
      testId={ids.reader.tap}
      label={t('tap.range')}
      value={tap === 'onward' ? 'onward' : 'once'}
      options={[
        { value: 'once', label: t('tap.once') },
        { value: 'onward', label: t('tap.onward') },
      ]}
      onChange={(value) => setSettings({ tap: value })}
    />
  )
}

/** 先是听谁的声音、能不能听，再是怎么练，最后才是管理录音。校对画面由阅读页打开 */
export function SoundPanel({ book, chapter, tall, isPhone, onLeave, onCorrect }: { book: Book; chapter: Chapter; tall: boolean; isPhone: boolean; onLeave(): void; onCorrect(): void }) {
  const { t } = useTranslation(['sound', 'common', 'reader'])
  const { rate, loop, gap } = useSettings()
  const background = useBackgroundPlayback((s) => s.on)
  const message = useToastOpen()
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
  const setupSpeech = () => {
    // 手机填完密钥后仍回到这个声音面板。
    if (!phoneSettings()) onLeave()
    openSettings('keys')
  }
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
    <Root role="dialog" aria-label={t('panel')} data-testid={ids.sound.panel} data-toast-room="" data-tall={tall ? '' : undefined} data-toast={message ? '' : undefined}>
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
        {option('ai', t('ai'), said ? t('spoken', { count: said, total: chapter.count }) : t('aiHint'))}
      </RadioGroup>
      {away && !aloud && <Action testId={ids.sound.download} icon={away.state === 'going' ? 'pause' : 'download'} label={away.state === 'away' ? t('download', { size: away.total }) : away.text} {...(away.state === 'away' && { hint: t('downloadHint') })} onClick={away.act} />}
      {speech !== 'on' ? (
        <Action testId={ids.sound.speechSetup} icon="spark" label={t('useAi')} hint={t('useAiKey')} onClick={setupSpeech} />
      ) : (
        aloud && (
          <>
            <Action testId={ids.sound.voicePick} icon="speak" label={t('voice')} hint={voiceLabel(voice)} onClick={leaving(() => openVoices(book.id))} />
            <Action testId={ids.sound.speechChapter} icon={said >= chapter.count ? 'check' : 'audio'} label={t('chapter.title')} hint={t(said >= chapter.count ? 'chapter.readyDetail' : 'chapter.ahead')} onClick={leaving(() => openPrepare({ bookId: book.id, chapterId: chapter.id, kind: 'speech' }))} />
          </>
        )
      )}
      <hr />
      <h3>{t('playback')}</h3>
      {!isPhone && (
        <RangeLine>
          <span>
            {t('reader:tap.range')}
            <small>{t('reader:tap.rangeHint')}</small>
          </span>
          <TapRange />
        </RangeLine>
      )}
      <Line>
        {t('rate')}
        <Segmented testId={ids.sound.rateOption} label={t('rate')} value={rate} options={RATES.map((r) => ({ value: r, label: r }))} onChange={setRate} />
      </Line>
      <SwitchLine>
        {t('loop')}
        <Switch testId={ids.sound.loopSwitch} label={t('loop')} checked={loop} onChange={setLoop} />
      </SwitchLine>
      <SwitchLine>
        {t('gap')}
        <Switch testId={ids.sound.gapSwitch} label={t('gap')} checked={gap} onChange={setGap} />
      </SwitchLine>
      <SwitchLine>
        <span>
          {t('background')}
          <small>{t('backgroundHint')}</small>
        </span>
        <Switch testId={ids.sound.backgroundSwitch} label={t('background')} checked={background} onChange={setBackgroundPlayback} />
      </SwitchLine>
      {recording && (
        <>
          <hr />
          <h3>{t('manage')}</h3>
          <RecordingActions book={book} onLeave={onLeave} onCorrect={onCorrect} />
        </>
      )}
    </Root>
  )
}

/** 书架和阅读共用录音操作，播放速度、循环等控制只在阅读器里显示。 */
export function RecordingActions({ book, onLeave, onCorrect }: { book: Book; onLeave(): void; onCorrect(): void }) {
  const { t } = useTranslation('sound')
  const { remove, copy, save } = useRecording(book)
  if (!book.recording) return null
  const needsLyrics = alignable(book)
  const replace = () => {
    onLeave()
    openRecording(book.id)
  }
  return (
    <>
      <AlignRow book={book} recording={book.recording} onOpen={onLeave} />
      {needsLyrics && <Action testId={ids.sound.replace} icon="swap" label={t('addLyrics')} onClick={replace} />}
      <Action testId={ids.sound.correct} icon="edit" label={t('correct')} onClick={onCorrect} />
      <Action testId={ids.sound.save} icon="save" label={t('saveLrc')} onClick={save} />
      <Action testId={ids.sound.copy} icon="copy" label={t('copyLrc')} onClick={copy} />
      {!needsLyrics && <Action testId={ids.sound.replace} icon="swap" label={t('replace')} onClick={replace} />}
      <Action testId={ids.sound.remove} icon="delete" danger label={t('remove')} onClick={remove} />
    </>
  )
}
