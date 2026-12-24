import { styled } from '@mui/material/styles'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { run, setSettings, setSpeaker, useCurrentBook, useData, useSettings } from '../../data/index.ts'
import { catalog, loadCatalog } from '../../engine/openrouter/index.ts'
import { speechModel, voicesOf } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { Button, closeToast, createDialogStore, Dialog, FootNote, RadioGroup, RadioOption, Spin } from '../../ui/index.ts'
import { playClip, player, useIsMaking } from './player.ts'
import { useMannerOf, useSpeechOn, useVoiceLabel } from './speech.ts'

/** 给一本书选，或者选默认的（null） */
const dialog = createDialogStore<{ bookId: string | null }>()
export const openVoices = (bookId: string | null = null): void => {
  closeToast()
  dialog.open({ bookId })
}
/** 跟着设置里的默认声音 */
const DEFAULT = ''
const List = styled('div')({ marginTop: 12, '& .MuiFormGroup-root': { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 4 } })

function Voice({ value, voice, lang, title }: { value: string; voice: string; lang: { code: string; speech: { trial: string } }; title?: string }) {
  const mannerOf = useMannerOf()
  const labelOf = useVoiceLabel()
  const busy = useIsMaking(trialOf(voice, lang))
  return (
    <RadioOption
      testId={ids.player.voiceOption}
      value={value}
      title={
        <>
          {title ?? voice}
          {busy && <Spin size={18} />}
        </>
      }
      detail={title ? labelOf(voice) : mannerOf(voice)}
    />
  )
}
const trialOf = (voice: string, lang: { code: string; speech: { trial: string } }) => ({ text: lang.speech.trial, lang: lang.code, voice })

/** 选用哪种声音念。点一下就选上，并且念一句给你听 */
export function VoiceDialog() {
  const { t } = useTranslation(['player', 'common'])
  const { open, value } = dialog.use()
  const { voice } = useSettings()
  const book = useData((s) => s.library.book(value?.bookId))
  const reading = useCurrentBook()
  const on = useSpeechOn() === 'on'
  // 列表取到了要再画一次，别家的模型有自己的一套声音
  useStore(catalog.speech)
  useEffect(() => {
    if (open) void loadCatalog('speech')
  }, [open])
  const lang = (book ?? reading)?.lang
  if (!lang) return null
  const now = book ? (book.record.speech?.voice ?? DEFAULT) : voice
  const choose = (it: string) => {
    if (book) {
      run(setSpeaker({ bookId: book.id, voice: it || null }))
      if (player.getState().playing) player.stop()
    } else setSettings({ voice: it })
    if (on) playClip(trialOf(it || voice, lang))
  }
  const close = () => {
    if (player.getState().clips) player.stop()
    dialog.close()
  }
  return (
    <Dialog
      testId={ids.player.voiceDialog}
      open={open}
      size="form"
      title={book ? t('voices.bookTitle') : t('voices.title')}
      description={on ? t('voices.hint') : t('voices.silent')}
      onClose={close}
      actions={
        <Button testId={ids.player.voiceClose} variant="filled" onClick={close}>
          {t('common:action.done')}
        </Button>
      }
    >
      <List>
        <RadioGroup label={t('voices.title')} value={now} onChange={choose}>
          {book && <Voice value={DEFAULT} voice={voice} lang={lang} title={t('voices.default')} />}
          {voicesOf(speechModel().voices).map((v) => (
            <Voice key={v} value={v} voice={v} lang={lang} />
          ))}
        </RadioGroup>
      </List>
      <FootNote sx={{ mt: 3 }}>{book ? t('voices.bookNote') : t('voices.note')}</FootNote>
    </Dialog>
  )
}
