import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { setSettings } from '../../data/index.ts'
import { chooseModel, modelFor, SYSTEM_VOICE } from '../../engine/models.ts'
import { askWith, hourCost } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { Button, closeToast, createDialogStore, Dialog, Fact, Facts, FootNote } from '../../ui/index.ts'
import { holdAudio } from './player.ts'

type Answer = 'ai' | 'system' | null
const dialog = createDialogStore<true>()
let waiting: ((answer: Answer) => void)[] = []
askWith(
  () =>
    new Promise((done) => {
      waiting.push(done)
      if (dialog.use.getState().open) return
      closeToast()
      dialog.open(true)
    }),
)
function answer(it: Answer) {
  // 做决定的这一下也算点过，声音才放得出来
  if (it) holdAudio()
  if (it === 'ai') setSettings({ speechAgreed: true })
  if (it === 'system') chooseModel('speech', { id: SYSTEM_VOICE, name: '' })
  dialog.close()
  for (const done of waiting) done(it)
  waiting = []
}

/** 第一次要花钱念以前问一次：多少钱，什么会发出去。以后在设置里改 */
export function SpeechDialog() {
  const { t } = useTranslation('player')
  const { open } = dialog.use()
  const [dollars, setDollars] = useState<number | null>(null)
  useEffect(() => {
    if (open) void hourCost().then(setDollars)
  }, [open])
  return (
    <Dialog
      testId={ids.player.askDialog}
      open={open}
      title={t('ask.title')}
      onClose={() => answer(null)}
      actions={
        <>
          <Button testId={ids.player.askSystem} onClick={() => answer('system')}>
            {t('ask.system')}
          </Button>
          <Button testId={ids.player.askAi} variant="filled" onClick={() => answer('ai')}>
            {t('ask.ai')}
          </Button>
        </>
      }
    >
      <Facts>
        <Fact icon="tag" title={dollars === null ? t('ask.costUnknown') : t('ask.cost', { dollars })}>
          {t('ask.costDetail')}
        </Fact>
        <Fact icon="check" title={t('ask.once')}>
          {t('ask.onceDetail')}
        </Fact>
        <Fact icon="send" title={t('ask.sent')}>
          {t('ask.sentDetail', { model: modelFor('speech').name })}
        </Fact>
      </Facts>
      <FootNote sx={{ mt: 4 }}>{t('ask.later')}</FootNote>
    </Dialog>
  )
}
