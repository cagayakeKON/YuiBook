import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { run, setSettings, setSpeaker, useCurrentBook, useData, useSettings } from '../../data/index.ts'
import { catalog } from '../../engine/openrouter/index.ts'
import { hourCost, speechModel, voicesOf } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { Button, closeToast, createDialogStore, Dialog, FootNote, RadioGroup, RadioOption } from '../../ui/index.ts'
import { canRedo, player, usePlayer } from './player.ts'
import { useMannerOf, useSpeechOn, useVoiceLabel } from './speech.ts'

/** 给一本书选，或者选默认的（null） */
const dialog = createDialogStore<{ bookId: string | null }>()
export const openVoices = (bookId: string | null = null): void => {
  closeToast()
  dialog.open({ bookId })
}
/** 跟着设置里的默认声音 */
const DEFAULT = ''
const List = styled('div')({ marginTop: 12, '& .MuiFormGroup-root': { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,236px),1fr))', gap: '4px 20px' } })

const Sample = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(72px,auto)',
  gap: 4,
  alignItems: 'center',
  overflowWrap: 'anywhere',
  '& small': { whiteSpace: 'normal' },
  '& > div': { textAlign: 'center', fontVariantNumeric: 'tabular-nums' },
  '& > div > small': { display: 'block', fontSize: '0.8rem' },
})
function Voice({ value, voice, lang, title, price, on }: { value: string; voice: string; lang: { code: string; speech: { trial: string } }; title?: string; price: number | null; on: boolean }) {
  const { t } = useTranslation('player')
  const mannerOf = useMannerOf()
  const labelOf = useVoiceLabel()
  const playing = usePlayer((s) => s.clipKind === 'sample' && s.clips?.[s.clip]?.sampleId === value)
  const making = usePlayer((s) => s.clipKind === 'sample' && s.clips?.[s.clip]?.voice === voice && s.making)
  const [cached, setCached] = useState<boolean | null>(null)
  const clip = trialOf(voice, lang)
  const { text, lang: code } = clip
  useEffect(() => {
    if (making) return
    let current = true
    setCached(null)
    void canRedo({ voice, text, lang: code }).then((found) => current && setCached(found))
    return () => {
      current = false
    }
  }, [voice, code, text, making])
  return (
    <Sample>
      <RadioOption testId={ids.player.voiceOption} value={value} title={title ?? voice} detail={title ? labelOf(voice) : mannerOf(voice)} />
      {on && (
        <div>
          <Button
            testId={ids.player.voiceTrial}
            data-id={value}
            busy={playing && making}
            data-state={playing ? 'playing' : cached ? 'cached' : 'ready'}
            disabled={cached === null && !playing}
            aria-label={t(playing ? 'voices.stopName' : 'voices.tryName', { voice })}
            onClick={() => (playing ? player.stop() : player.playClips([{ ...clip, sampleId: value }], 0, 'sample'))}
          >
            {t(playing ? 'voices.stop' : 'voices.try')}
          </Button>
          <small>{cached ? t('voices.saved') : price === null ? t('voices.unknown') : t('voices.cost', { dollars: price })}</small>
        </div>
      )}
    </Sample>
  )
}
const trialOf = (voice: string, lang: { code: string; speech: { trial: string } }) => ({ text: lang.speech.trial, lang: lang.code, voice })

/** 单选只改变后续朗读。试听独立播放，不写入默认设置。 */
export function VoiceDialog() {
  const { t } = useTranslation(['player', 'common'])
  const { open, value } = dialog.use()
  const { voice } = useSettings()
  const [hour, setHour] = useState<number | null>(null)
  const book = useData((s) => s.library.book(value?.bookId))
  const reading = useCurrentBook()
  const on = useSpeechOn() === 'on'
  // 列表取到了要再画一次，别家的模型有自己的一套声音
  useStore(catalog.speech)
  useEffect(() => {
    if (!open) return
    let live = true
    setHour(null)
    void hourCost().then((cost) => live && setHour(cost))
    return () => {
      live = false
    }
  }, [open])
  const lang = (book ?? reading)?.lang
  if (!lang) return null
  const price = hour === null ? null : Math.max(0.001, (lang.seconds(lang.speech.trial) * hour) / 3600)
  const now = book ? (book.record.speech?.voice ?? DEFAULT) : voice
  const choose = (it: string) => {
    if (book) {
      run(setSpeaker({ bookId: book.id, voice: it || null }))
    } else setSettings({ voice: it })
  }
  const close = () => {
    if (player.getState().clipKind === 'sample') player.stop()
    dialog.close()
  }
  return (
    <Dialog testId={ids.player.voiceDialog} open={open} size="form" title={book ? t('voices.bookTitle') : t('voices.title')} description={on ? t('voices.hint') : t('voices.silent')} onClose={close} closeId={ids.player.voiceClose}>
      <List>
        <RadioGroup label={t('voices.title')} value={now} onChange={choose}>
          {book && <Voice on={on} price={price} value={DEFAULT} voice={voice} lang={lang} title={t('voices.default')} />}
          {voicesOf(speechModel().voices).map((v) => (
            <Voice on={on} price={price} key={v} value={v} voice={v} lang={lang} />
          ))}
        </RadioGroup>
      </List>
      <FootNote sx={{ mt: 3 }}>{book ? t('voices.bookNote') : t('voices.note')}</FootNote>
    </Dialog>
  )
}
