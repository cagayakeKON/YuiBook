import type { CloudSpace } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cleanup, useData } from '../../data/index.ts'
import { forgetBook, spaceLeft, useCloud } from '../../data/sync/index.ts'
import { report } from '../../diagnostics.ts'
import { ids } from '../../testids.ts'
import { Bar, Button, createDialogStore, Dialog, Notice, toast } from '../../ui/index.ts'
import { Block, Card, Group, Lead, Line } from './parts.tsx'

interface Kept {
  id: string
  title: string
  size: number
  removed: boolean
}
const dialog = createDialogStore<{ id: string; title: string; done(): void }>()
/** 到了这么满，就提醒看看哪本书占得多 */
const NEAR = 0.9

/** 云端空间：用了多少、每本书占多少。从书架上移除了的，可以彻底删掉 */
export function CloudSettings() {
  const { t } = useTranslation('account')
  const [space, setSpace] = useState<CloudSpace | null>(null)
  const [lost, setLost] = useState(false)
  const { books, full } = useCloud()
  const records = useData((s) => s.records.books)
  const [revision, refresh] = useState(0)
  const look = () => refresh((attempt) => attempt + 1)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 书的变化和手动清理都会使原来的统计失效
  useEffect(() => {
    let active = true
    void spaceLeft().then(
      (value) => {
        if (!active) return
        setLost(false)
        setSpace(value)
      },
      () => {
        if (!active) return
        setSpace(null)
        setLost(true)
        report({ area: 'sync', level: 'warning', code: 'sync.failed', visible: true })
      },
    )
    return () => {
      active = false
    }
  }, [books, revision])
  const all = [...books]
    .map(([id, { size }]): Kept => {
      const book = records.get(id)
      return { id, title: book?.title ?? t('cloud.gone'), size, removed: book?.removedAt !== null }
    })
    .filter((b) => b.size > 0)
    .sort((a, b) => b.size - a.size)
  const near = !!space && space.used > space.limit * NEAR
  return (
    <>
      <Lead>{t('cloud.lead')}</Lead>
      {(full || near) && (
        <Notice testId={ids.account.notice} bad={full} title={t(full ? 'full' : 'cloud.near')}>
          {t('cloud.fullLead')}
        </Notice>
      )}
      {(space || lost) && (
        <Lead data-testid={ids.account.cloudUsed} style={{ marginBottom: 8 }}>
          {space ? t('cloud.used', { used: space.used, limit: space.limit }) : t('cloud.offline')}
        </Lead>
      )}
      {space && <Bar percent={(space.used / Math.max(1, space.limit)) * 100} />}
      {([true, false] as const).map((removed) => {
        const mine = all.filter((b) => b.removed === removed)
        return (
          mine.length > 0 && (
            <Block key={`${removed}`}>
              <Group>{t(removed ? 'cloud.removed' : 'cloud.books')}</Group>
              <Card>
                {mine.map(({ id, title, size }) => (
                  <Line key={id} data-testid={ids.account.cloudBook} data-id={id} title={title} hint={t('cloud.size', { size })}>
                    {removed && (
                      <Button testId={ids.account.cloudDelete} data-id={id} onClick={() => dialog.open({ id, title, done: look })}>
                        {t('cloud.delete')}
                      </Button>
                    )}
                  </Line>
                ))}
              </Card>
            </Block>
          )
        )
      })}
      {!all.length && <Lead>{t('cloud.none')}</Lead>}
      <DeleteDialog />
    </>
  )
}
/** 正文、录音、解释、朗读一起删，每台设备上的也会跟着没有 */
async function deleteBook(id: string): Promise<void> {
  await forgetBook(id, () => cleanup.erase(id))
}
function DeleteDialog() {
  const { t } = useTranslation(['account', 'common'])
  const { value, open, session } = dialog.use()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<number | null>(null)
  if (!value) return null
  const { id, title, done } = value
  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      await deleteBook(id)
      dialog.close()
      toast(t('cloud.deleted', { title }))
    } catch {
      report({ area: 'sync', code: 'sync.failed', level: 'error', visible: true })
      setFailed(session)
    } finally {
      setBusy(false)
      done()
    }
  }
  return (
    <Dialog
      testId={ids.account.cloudDialog}
      size="small"
      open={open}
      title={t('cloud.ask', { title })}
      onClose={() => !busy && dialog.close()}
      onSubmit={() => void submit()}
      actions={
        <>
          <Button testId={ids.account.cloudCancel} disabled={busy} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.account.cloudSubmit} variant="filled" type="submit" busy={busy}>
            {t('cloud.delete')}
          </Button>
        </>
      }
    >
      <Lead>{t('cloud.askLead')}</Lead>
      {failed === session && <p role="alert">{t('cloud.failed')}</p>}
    </Dialog>
  )
}
