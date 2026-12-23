import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, RATES, type Recording, run, setSettings, setVoice, type Tap, useSettings, usesRecording } from '../../data/index.ts'
import { spokenIn, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { onVoices, voiceName } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { Floating, Icon, type IconName, Pressable, RadioGroup, RadioOption, Segmented, Switch } from '../../ui/index.ts'
import { openVoices, player, setGap, setLoop, setRate, useMannerOf, useSpeechOn, useSpoken } from '../player/index.ts'
import { openSettings } from '../settings/index.ts'
import { AlignRow, chaptersAligned } from './AlignRow.tsx'
import { openSpeakChapter } from './SpeakChapter.tsx'
import { openRecording } from './store.ts'
import { useRecording } from './useRecording.ts'

const Root = styled(Floating)({
  right: 'calc(var(--panel) + max(14px,var(--pad) - 14px))',
  bottom: 100,
  width: 'min(400px,calc(100vw - 24px))',
  maxHeight: 'calc(100dvh - 112px)',
  overflow: 'auto',
  borderRadius: 24,
  padding: 10,
  fontSize: 15,
  lineHeight: 1.65,
  '&[data-tall]': { right: 12, bottom: 134, maxHeight: 'calc(100dvh - 146px)' },
  '& hr': { border: 0, borderTop: `1px solid ${role('outline-variant')}`, margin: '8px 12px' },
  '& small': { display: 'block', fontSize: 13, color: role('on-surface-variant') },
})
const Row = styled(Pressable)({ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 52, padding: '0 12px', borderRadius: radius.field, fontSize: 'inherit', '& > svg': { width: 22, height: 22, color: role('on-surface-variant') } })
const Line = styled('div')({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, padding: '0 8px 0 12px', '&:has(.MuiToggleButtonGroup-root)': { paddingRight: 2 }, '& .MuiToggleButton-root': { minWidth: 44, padding: '0 11px' } })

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
export function SoundPanel({ book, chapter, title, tall, onCorrect }: { book: Book; chapter: Chapter; title: string; tall: boolean; onCorrect(): void }) {
  const { t } = useTranslation(['sound', 'common'])
  const { rate, loop, gap, tap } = useSettings()
  const [, refresh] = useState(0)
  useEffect(() => onVoices(() => refresh((n) => n + 1)), [])
  const { remove, copy, save } = useRecording(book)
  const { recording } = book
  const speech = useSpeechOn()
  const voice = voiceOf(book)
  const mannerOf = useMannerOf()
  const said = spokenIn(book, chapter, useSpoken(book.id, voice))
  const aloud = !usesRecording(book)
  const pick = () => openRecording(book.id)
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
      {speech !== 'on' ? (
        <Action testId={ids.sound.speechSetup} icon="spark" label={t('useAi')} hint={t(speech === 'key' ? 'useAiKey' : 'useAiModel')} onClick={() => openSettings(speech === 'key' ? 'keys' : 'models')} />
      ) : (
        aloud && (
          <>
            <Action testId={ids.sound.voicePick} icon="speak" label={t('voice')} hint={[voice, mannerOf(voice)].filter(Boolean).join(' · ')} onClick={() => openVoices(book.id)} />
            <Action testId={ids.sound.speechChapter} icon={said >= chapter.count ? 'check' : 'audio'} label={t('chapter.title')} hint={t(said >= chapter.count ? 'chapter.readyDetail' : 'chapter.ahead')} onClick={() => openSpeakChapter({ bookId: book.id, chapterId: chapter.id, title })} />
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
          <AlignRow book={book} recording={recording} />
          <Action testId={ids.sound.correct} icon="edit" label={t('correct')} onClick={onCorrect} />
          <Action testId={ids.sound.save} icon="list" label={t('saveLrc')} onClick={save} />
          <Action testId={ids.sound.copy} icon="copy" label={t('copyLrc')} onClick={copy} />
          <Action testId={ids.sound.replace} icon="plus" label={t('replace')} onClick={pick} />
          <Action testId={ids.sound.remove} icon="close" label={t('remove')} onClick={remove} />
        </>
      )}
    </Root>
  )
}
