import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cleanup, explainTable, type Spent, soundTable, useData } from '../../data/index.ts'
import { report } from '../../diagnostics.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, createDialogStore, Dialog, Notice, toast } from '../../ui/index.ts'
import { Card, Group, Lead, Line } from './parts.tsx'
import { tidyStored } from './store.ts'

const KINDS = ['explain', 'speech'] as const
interface Kept {
  kind: (typeof KINDS)[number]
  /** null 是词条和查询，或者单词和例句 */
  bookId: string | null
  count: number
  bytes: number
  cost: number
}
type Stored = Kept[] | null | 'failed'
/** 解释和朗读都读完才知道总数。旧请求不能覆盖刚刷新的一次。 */
function useStored(): [Stored, () => void] {
  const [{ revision, rows }, set] = useState<{ revision: number; rows: Stored }>({ revision: 0, rows: null })
  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [explains, said] = await Promise.all([explainTable.sizes(), soundTable.sizes()])
        if (!active) return
        const rows: Kept[] = [...explains.map((s) => ({ ...s, kind: 'explain' as const })), ...said.map((s) => ({ ...s, kind: 'speech' as const }))]
        set({ revision, rows })
      } catch {
        if (!active) return
        report({ area: 'settings', level: 'warning', code: 'storage.read', visible: true })
        set({ revision, rows: 'failed' })
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [revision])
  return [rows, () => set((previous) => ({ revision: previous.revision + 1, rows: null }))]
}

export function ReadFailure({ retry, usage = false }: { retry(): void; usage?: boolean }) {
  const { t } = useTranslation(['settings', 'common'])
  return (
    <Notice
      testId={ids.settings.storedFailure}
      bad
      title={t(usage ? 'section.usage' : 'usage.stored.title')}
      action={
        <Button testId={ids.settings.storedRetry} variant="tonal" onClick={retry}>
          {t('common:action.retry')}
        </Button>
      }
    >
      {t(usage ? 'usage.readFailed' : 'usage.stored.readFailed')}
    </Notice>
  )
}

/** 存下来的内容：再听了几次没花钱，占多少空间 */
export function StoredCard({ saved }: { saved?: Spent }) {
  const { t } = useTranslation('settings')
  const [all, look] = useStored()
  if (all === 'failed') return <ReadFailure retry={look} />
  if (!all?.length) return null
  const bytes = all.reduce((n, s) => n + s.bytes, 0)
  return (
    <>
      <Group>{t('usage.stored.title')}</Group>
      <Card data-testid={ids.settings.usageStored}>
        {!!saved?.reused && <Line title={t('usage.stored.reused', { count: saved.reused })} hint={t('usage.stored.saved', { cost: saved.savedCost, tokens: saved.savedTokens })} />}
        <Line title={t('usage.stored.size', { size: bytes })} hint={t('usage.stored.hint')}>
          <Button testId={ids.settings.usageTidy} variant="tonal" onClick={() => tidyStored(true)}>
            {t('usage.stored.tidy')}
          </Button>
        </Line>
      </Card>
    </>
  )
}

const dialog = createDialogStore<Kept & { title: string; done(): void }>()
const Row = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  gap: '0 12px',
  alignItems: 'center',
  padding: '12px 10px 12px 18px',
  background: role('paper'),
  '& b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
const idOf = ({ kind, bookId }: Kept) => `${kind}/${bookId ?? ''}`
/** 整理：一本一本删。是花钱买的，所以先问一次 */
export function StoredContent() {
  const { t } = useTranslation('settings')
  const [all, look] = useStored()
  const books = useData((s) => s.records.books)
  if (all === 'failed') return <ReadFailure retry={look} />
  const titleOf = ({ kind, bookId }: Kept) => (bookId === null ? t(`usage.stored.${kind}.rest`) : (books.get(bookId)?.title ?? t('usage.goneBook')))
  return (
    <>
      <Lead>{t('usage.stored.lead')}</Lead>
      {KINDS.map((kind) => {
        const mine = all?.filter((s) => s.kind === kind) ?? []
        if (!mine.length) return null
        return (
          <section key={kind}>
            <Group>{t(`usage.stored.${kind}.title`)}</Group>
            <Card sx={{ marginBottom: '24px' }}>
              {mine.map((s) => (
                <Row key={idOf(s)} data-testid={ids.settings.storedRow} data-id={idOf(s)}>
                  <div>
                    <b>{titleOf(s)}</b>
                    <small>{t(s.bookId === null ? 'usage.stored.restRow' : 'usage.stored.row', { count: s.count, size: s.bytes, cost: s.cost })}</small>
                  </div>
                  <Button testId={ids.settings.storedRemove} data-id={idOf(s)} onClick={() => dialog.open({ ...s, title: titleOf(s), done: look })}>
                    {t('usage.stored.remove')}
                  </Button>
                </Row>
              ))}
            </Card>
          </section>
        )
      })}
      {all?.length === 0 && <Lead>{t('usage.stored.none')}</Lead>}
      <RemoveDialog />
    </>
  )
}
function RemoveDialog() {
  const { t } = useTranslation(['settings', 'common'])
  const { value, open } = dialog.use()
  if (!value) return null
  const remove = async () => {
    dialog.close()
    try {
      await cleanup.clear(value.bookId, value.kind)
      toast(t('usage.stored.removed'))
    } catch {
      report({ area: 'settings', level: 'error', code: 'storage.cleanup', visible: true })
      toast(t('usage.stored.failed'))
    }
    value.done()
  }
  return (
    <Dialog
      testId={ids.settings.storedDialog}
      size="small"
      open={open}
      title={t(`usage.stored.${value.kind}.askTitle`, { title: value.title })}
      onClose={dialog.close}
      onSubmit={() => void remove()}
      actions={
        <>
          <Button testId={ids.settings.storedCancel} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.settings.storedSubmit} variant="filled" type="submit">
            {t('usage.stored.remove')}
          </Button>
        </>
      }
    >
      <Lead>{t(value.kind === 'explain' && value.bookId === null ? 'usage.stored.explain.askRest' : `usage.stored.${value.kind}.ask`, { cost: value.cost })}</Lead>
    </Dialog>
  )
}
