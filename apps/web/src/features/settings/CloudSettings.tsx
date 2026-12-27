import type { CloudSpace } from '@yuibook/shared'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { cleanup, useData } from '../../data/index.ts'
import { forgetBook, spaceLeft, useCloud } from '../../data/sync/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { attempt } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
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

function useCloudSpace(summary = false) {
  const [space, setSpace] = useState<CloudSpace | null>(null)
  const [lost, setLost] = useState(false)
  const books = useCloud((s) => s.books)
  const [revision, refresh] = useState(0)
  const look = () => refresh((attempt) => attempt + 1)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 书的变化和手动清理都会使原来的统计失效
  useEffect(() => {
    let active = true
    const lostConnection = () => {
      active = false
      setLost(true)
      setSpace(null)
    }
    window.addEventListener('offline', lostConnection)
    window.addEventListener('online', look)
    void attempt(spaceLeft, { area: 'sync', level: 'warning', code: 'sync.failed', visible: !summary }).then((result) => {
      if (!active) return
      setLost(!result.ok)
      setSpace(result.ok ? result.value : null)
    })
    return () => {
      active = false
      window.removeEventListener('offline', lostConnection)
      window.removeEventListener('online', look)
    }
  }, [books, revision, summary])
  return { space, lost, look, books }
}

export function CloudSummary() {
  const { t } = useTranslation('account')
  const { space } = useCloudSpace(true)
  if (!space) return null
  return (
    <div style={{ background: role('surface-container-low'), padding: '16px 20px', borderRadius: corner.field, marginTop: 16 }}>
      <Lead data-testid={ids.account.cloudUsed}>
        {t('cloud.title')} · {t('cloud.used', { used: space.used, limit: space.limit })}
      </Lead>
      <Bar percent={Math.min(100, (space.used / Math.max(1, space.limit)) * 100)} />
    </div>
  )
}

/** 云端空间：用了多少、每本书占多少。从书架上移除了的，可以彻底删掉 */
export function CloudSettings() {
  const { t } = useTranslation(['account', 'common'])
  const jobs = useStore(queue.jobs)
  const full = useCloud((s) => s.full)
  const { space, lost, look, books } = useCloudSpace()
  const records = useData((s) => s.records.books)
  const all = [...books]
    .map(([id, { size }]): Kept => {
      const book = records.get(id)
      return { id, title: book?.title ?? t('cloud.gone'), size, removed: book?.removedAt !== null }
    })
    .filter((b) => b.size > 0)
    .sort((a, b) => b.size - a.size)
  const near = !!space && space.used >= space.limit * NEAR
  const affected = Object.values(jobs).filter((j) => j.kind === 'upload' && j.error === 'cloud.full' && (j.state === 'paused' || j.state === 'failed'))
  return (
    <>
      <Lead>{t('cloud.lead')}</Lead>
      {space && (full || near) && (
        <Notice testId={ids.account.notice} bad={full} title={t(full ? 'full' : 'cloud.near')}>
          {t(full ? 'cloud.fullLead' : 'cloud.nearLead')}
          {full &&
            affected.map((job) => (
              <span key={job.id} style={{ display: 'block', overflowWrap: 'anywhere' }}>
                {t('cloud.affected', { title: records.get(job.bookId)?.title ?? t('cloud.gone') })}
              </span>
            ))}
        </Notice>
      )}
      {(space || lost) && (
        <Lead data-testid={ids.account.cloudUsed} style={{ margin: '16px 0 8px' }}>
          {space ? `${t('cloud.used', { used: space.used, limit: space.limit })} · ${t('cloud.left', { size: Math.max(0, space.limit - space.used) })}` : t('cloud.offline')}
        </Lead>
      )}
      {lost && (
        <Button testId={ids.account.cloudRetry} onClick={look}>
          {t('common:action.retry')}
        </Button>
      )}
      {space && <Bar percent={Math.min(100, (space.used / Math.max(1, space.limit)) * 100)} />}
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
                      <Button testId={ids.account.cloudDelete} color="error" data-id={id} onClick={() => dialog.open({ id, title, done: look })}>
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
      {!all.length && !!space && <Lead>{t('cloud.none')}</Lead>}
      <DeleteDialog />
    </>
  )
}
/** 正文、录音、解释、朗读一起删，每台设备上的也会跟着没有 */
async function deleteBook(id: string): Promise<void> {
  await forgetBook(id, async () => {
    await cleanup.erase(id)
  })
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
    const result = await attempt(() => deleteBook(id), { area: 'sync', code: 'sync.failed', level: 'error', visible: true })
    setBusy(false)
    if (result.ok) {
      dialog.close()
      toast(t('cloud.deleted', { title }))
    } else setFailed(session)
    done()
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
          <Button testId={ids.account.cloudSubmit} variant="filled" color="error" type="submit" busy={busy}>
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
