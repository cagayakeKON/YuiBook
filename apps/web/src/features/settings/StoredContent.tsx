import { styled } from '@mui/material/styles'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cloud, explainTable, type Spent, soundTable, useData, WORDS } from '../../data/index.ts'
import { removeAnswers } from '../../engine/explain/index.ts'
import { sentencePrefix, sounds } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button, createDialogStore, Dialog, toast } from '../../ui/index.ts'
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
/** 每本书存了多少解释、多少朗读。删掉以后再数一遍 */
function useStored(): [Kept[] | null, () => void] {
  const [all, setAll] = useState<Kept[] | null>(null)
  const look = useCallback(() => {
    void Promise.all([explainTable.sizes().catch(() => []), soundTable.sizes().catch(() => [])]).then(([explains, said]) => setAll([...explains.map((s) => ({ ...s, kind: 'explain' as const })), ...said.map((s) => ({ ...s, kind: 'speech' as const }))]))
  }, [])
  useEffect(look, [look])
  return [all, look]
}

/** 存下来的内容：再听了几次没花钱，占多少空间 */
export function StoredCard({ saved }: { saved?: Spent }) {
  const { t } = useTranslation('settings')
  const [all] = useStored()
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
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  '& small': { display: 'block', fontSize: 14, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
const idOf = ({ kind, bookId }: Kept) => `${kind}/${bookId ?? ''}`
/** 整理：一本一本删。是花钱买的，所以先问一次 */
export function StoredContent() {
  const { t } = useTranslation('settings')
  const [all, look] = useStored()
  const books = useData((s) => s.records.books)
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
async function forget({ kind, bookId }: Kept): Promise<void> {
  // 别的设备做的也先拿来，再一起删
  if (bookId !== null) await cloud.freshen(bookId)
  if (kind === 'explain') return bookId === null ? removeAnswers() : explainTable.removeBook(bookId)
  const prefix = bookId === null ? WORDS : sentencePrefix(bookId)
  await soundTable.remove(prefix)
  sounds.forget(prefix)
}
function RemoveDialog() {
  const { t } = useTranslation(['settings', 'common'])
  const { value, open } = dialog.use()
  if (!value) return null
  const remove = async () => {
    dialog.close()
    try {
      await forget(value)
      toast(t('usage.stored.removed'))
    } catch {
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
