import { styled } from '@mui/material/styles'
import { type AppKeys, appManual } from '@yuibook/shared'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { connected } from '../../data/apps.ts'
import { troubleOf } from '../../data/sync/server.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, createDialogStore, Dialog, Field, toast } from '../../ui/index.ts'
import { whyNot } from '../account/index.ts'
import { Card, Line } from './parts.tsx'

export const registerDialog = createDialogStore<{ done(): void }>()
const Status = styled('p')({ minHeight: 20, marginTop: 12, fontSize: typeSize.caption, lineHeight: '20px', color: role('error'), textWrap: 'pretty' })

/** 手动登记一个应用：填名字和回调地址，拿到编号和密钥 */
export function RegisterDialog() {
  const { value, session, open } = registerDialog.use()
  return value ? <Form key={session} open={open} done={value.done} /> : null
}
function Form({ open, done }: { open: boolean; done(): void }) {
  const { t } = useTranslation(['apps', 'common'])
  const { t: account } = useTranslation('account')
  const [name, setName] = useState('')
  const [redirect, setRedirect] = useState('')
  const [keys, setKeys] = useState<AppKeys | null>(null)
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => {
    registerDialog.close()
    if (keys) done()
  }
  const submit = async () => {
    if (keys) return close()
    if (busy) return
    const asked = appManual.safeParse({ name, redirect: redirect.trim() })
    if (!asked.success) return setWrong(name.trim() ? t('manual.wrong') : '')
    setBusy(true)
    try {
      setKeys(await connected.register(asked.data.name, asked.data.redirect))
      setWrong('')
    } catch (e) {
      setWrong(whyNot(troubleOf(e), account))
    }
    setBusy(false)
  }
  const copy = async (text: string) => toast((await copyText(text)) ? t('manual.copied') : t('common:message.copyFailed'))
  return (
    <Dialog
      testId={ids.apps.dialog}
      open={open}
      size="small"
      title={keys ? t('manual.made') : t('manual.title')}
      description={keys ? t('manual.madeLead') : t('manual.lead')}
      onClose={close}
      onSubmit={() => void submit()}
      actions={
        <>
          {!keys && (
            <Button testId={ids.apps.cancel} disabled={busy} onClick={close}>
              {t('common:action.cancel')}
            </Button>
          )}
          <Button testId={ids.apps.submit} variant="filled" type="submit" busy={busy}>
            {keys ? t('manual.done') : t('manual.submit')}
          </Button>
        </>
      }
    >
      {keys ? (
        <Card sx={{ mt: 2 }}>
          <Line data-testid={ids.apps.id} title={t('manual.id')} hint={keys.id}>
            <Button testId={ids.apps.copyKey} data-id="id" variant="tonal" aria-label={t('manual.copyId')} onClick={() => void copy(keys.id)}>
              {t('address.copy')}
            </Button>
          </Line>
          <Line data-testid={ids.apps.secret} title={t('manual.secret')} hint={keys.secret}>
            <Button testId={ids.apps.copyKey} data-id="secret" variant="tonal" aria-label={t('manual.copySecret')} onClick={() => void copy(keys.secret)}>
              {t('address.copy')}
            </Button>
          </Line>
        </Card>
      ) : (
        <>
          <Field testId={ids.apps.name} label={t('manual.name')} autoFocus maxLength={40} value={name} onChange={setName} />
          <Field testId={ids.apps.redirect} label={t('manual.redirect')} type="url" value={redirect} onChange={setRedirect} />
          <Status role="alert" data-testid={ids.apps.status}>
            {wrong}
          </Status>
        </>
      )}
    </Dialog>
  )
}
