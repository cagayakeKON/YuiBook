import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, RATES, type Recording, run, setSettings, setVoice, type Tap, useSettings, usesRecording } from '../../data/index.ts'
import { spokenIn, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { onVoices, voiceName } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Floating, Icon, type IconName, Pressable, RadioGroup, RadioOption, Segmented, Switch } from '../../ui/index.ts'
import { useCloudBook } from '../cloud/index.ts'
import { openVoices, player, setGap, setLoop, setRate, useSpeechOn, useSpoken, useVoiceLabel } from '../player/index.ts'
import { openPrepare } from '../prepare/index.ts'
import { openSettings } from '../settings/index.ts'
import { AlignRow, chaptersAligned } from './AlignRow.tsx'
import { openRecording } from './store.ts'
import { useRecording } from './useRecording.ts'

const Root = styled(Floating)({
  right: 'calc(var(--panel) + max(14px,var(--pad) - 14px))',
  bottom: 100,
  width: 'min(400px,calc(100vw - 24px))',
  maxHeight: 'calc(100dvh - 112px)',
  overflow: 'auto',
  borderRadius: corner.surface,
  padding: 10,
  fontSize: typeSize.bodySmall,
  lineHeight: 1.65,
  // 下面还有东西时，底边有一道影子；到底了就没有
  background: `linear-gradient(transparent, ${role('paper')} 70%) 0 100%/100% 44px no-repeat local, linear-gradient(transparent, light-dark(#00000024,#0009)) 0 100%/100% 18px no-repeat scroll, ${role('paper')}`,
  '&[data-tall]': { right: 12, bottom: 134, maxHeight: 'calc(100dvh - 146px)' },
  '& hr': { border: 0, borderTop: `1px solid ${role('outline-variant')}`, margin: '8px 12px' },
  '& small': { display: 'block', fontSize: typeSize.captionSmall, color: role('on-surface-variant') },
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
  '& > svg:last-child:not(:first-child)': { width: 20, height: 20, margin: '0 0 0 auto', transition: 'transform .15s' },
  '&[aria-expanded=true] > svg:last-child': { transform: 'rotate(180deg)' },
})
const Managing = styled('div')({})
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, padding: '0 12px', '& .MuiToggleButton-root': { minWidth: 44, padding: '0 11px' } })

/** 几个选项放不进一行：名字、选项、说明各占一行 */
const Choice = styled('div')({ padding: '8px 12px 10px', '& > .MuiToggleButtonGroup-root': { display: 'flex', margin: '8px 0 6px', '& > .MuiToggleButton-root': { flex: '1 1 auto', padding: '0 8px' } } })
const TAPS: readonly Tap[] = ['onward', 'once', 'quiet']

function Action({ testId, icon, label, hint, onClick }: { testId: string; icon: IconName; label: string; hint?: string; onClick(): void }) {
  return (
    <Row data-testid={testId} onClick={onClick}>
      <Icon name={icon} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </Row>
  )
}

/** 听哪种声音、多快、要不要重复。有录音时还能校对每句的时间。校对画面由阅读页打开 */
export function SoundPanel({ book, chapter, tall, onLeave, onCorrect }: { book: Book; chapter: Chapter; tall: boolean; onLeave(): void; onCorrect(): void }) {
  const { t } = useTranslation(['sound', 'common'])
  const { rate, loop, gap, tap } = useSettings()
  const [, refresh] = useState(0)
  useEffect(() => onVoices(() => refresh((n) => n + 1)), [])
  const { remove, copy, save } = useRecording(book)
  const { recording } = book
  const away = useCloudBook(book)
  const speech = useSpeechOn()
  const voice = voiceOf(book)
  const voiceLabel = useVoiceLabel()
  const said = spokenIn(book, chapter, useSpoken(book.id, voice))
  const aloud = !usesRecording(book)
  const [managing, setManaging] = useState(false)
  /** 要打开别的窗口：先把这一块收起来，不留在后面 */
  const leaving = (open: () => void) => () => {
    onLeave()
    open()
  }
  const pick = leaving(() => openRecording(book.id))
  const about = (r: Recording) => {
    const duration = clock(r.duration)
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
    <Root role="dialog" aria-label={t('panel')} data-testid={ids.sound.panel} data-tall={tall ? '' : undefined}>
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
      <hr />
      <Choice>
        {t('tap.label')}
        <Segmented testId={ids.sound.tap} label={t('tap.label')} value={tap} options={TAPS.map((value) => ({ value, label: t(`tap.${value}`) }))} onChange={(value) => setSettings({ tap: value })} />
        <small>{t(`tap.${tap}Hint`)}</small>
      </Choice>
      <Line>
        {t('rate')}
        <Segmented testId={ids.sound.rateOption} label={t('rate')} value={rate} options={RATES.map((r) => ({ value: r, label: r }))} onChange={setRate} />
      </Line>
      <Line>
        {t('loop')}
        <Switch testId={ids.sound.loopSwitch} label={t('loop')} checked={loop} onChange={setLoop} />
      </Line>
      <Line>
        {t('gap')}
        <Switch testId={ids.sound.gapSwitch} label={t('gap')} checked={gap} onChange={setGap} />
      </Line>
      {recording && (
        <>
          <hr />
          <AlignRow book={book} recording={recording} onOpen={onLeave} />
          <Action testId={ids.sound.correct} icon="edit" label={t('correct')} onClick={onCorrect} />
          <Row data-testid={ids.sound.manage} aria-expanded={managing} onClick={() => setManaging(!managing)}>
            <Icon name="more" />
            <span>{t('manage')}</span>
            <Icon name="chevronDown" size={20} />
          </Row>
          {managing && (
            <Managing ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
              <Action testId={ids.sound.save} icon="note" label={t('saveLrc')} onClick={save} />
              <Action testId={ids.sound.copy} icon="copy" label={t('copyLrc')} onClick={copy} />
              <Action testId={ids.sound.replace} icon="plus" label={t('replace')} onClick={pick} />
              <Action testId={ids.sound.remove} icon="close" label={t('remove')} onClick={remove} />
            </Managing>
          )}
        </>
      )}
    </Root>
  )
}
