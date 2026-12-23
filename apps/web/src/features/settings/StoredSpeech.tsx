import { styled } from '@mui/material/styles'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Spent, type Stored, soundTable, useData, WORDS } from '../../data/index.ts'
import { sentencePrefix, sounds } from '../../engine/speech/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button, createDialogStore, Dialog, toast } from '../../ui/index.ts'
import { Card, Group, Lead, Line } from './parts.tsx'
import { tidySpeech } from './store.ts'

const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1e6))
/** 每本书存了多少朗读。删掉以后再数一遍 */
function useStored(): [Stored[] | null, () => void] {
  const [all, setAll] = useState<Stored[] | null>(null)
  const look = useCallback(() => {
    soundTable.sizes().then(setAll, () => setAll([]))
  }, [])
  useEffect(look, [look])
  return [all, look]
}

/** 存下来的朗读：再听了几次没花钱，占多少空间 */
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
        <Line title={t('usage.stored.size', { size: megabytes(bytes) })} hint={t('usage.stored.hint')}>
          <Button testId={ids.settings.usageTidy} variant="tonal" onClick={() => tidySpeech(true)}>
            {t('usage.stored.tidy')}
          </Button>
        </Line>
      </Card>
    </>
  )
}

const dialog = createDialogStore<{ bookId: string | null; title: string; cost: number; done(): void }>()
const Row = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  gap: '0 12px',
  alignItems: 'center',
  padding: '12px 10px 12px 18px',
  background: role('surface-container'),
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  '& small': { display: 'block', fontSize: 14, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
/** 整理：一本一本删。是花钱买的，所以先问一次 */
export function StoredSpeech() {
  const { t } = useTranslation('settings')
  const [all, look] = useStored()
  const books = useData((s) => s.records.books)
  const titleOf = (id: string | null) => (id === null ? t('usage.stored.words') : (books.get(id)?.title ?? t('usage.goneBook')))
  return (
    <>
      <Lead>{t('usage.stored.lead')}</Lead>
      <Card>
        {all?.map((s) => (
          <Row key={s.bookId} data-testid={ids.settings.storedRow} data-id={s.bookId ?? ''}>
            <div>
              <b>{titleOf(s.bookId)}</b>
              <small>{t(s.bookId === null ? 'usage.stored.wordRow' : 'usage.stored.row', { count: s.count, size: megabytes(s.bytes), cost: s.cost })}</small>
            </div>
            <Button testId={ids.settings.storedRemove} data-id={s.bookId ?? ''} onClick={() => dialog.open({ bookId: s.bookId, title: titleOf(s.bookId), cost: s.cost, done: look })}>
              {t('usage.stored.remove')}
            </Button>
          </Row>
        ))}
      </Card>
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
    const prefix = value.bookId === null ? WORDS : sentencePrefix(value.bookId)
    try {
      await soundTable.remove(prefix)
      sounds.forget(prefix)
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
      title={t('usage.stored.askTitle', { title: value.title })}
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
      <Lead>{t('usage.stored.ask', { cost: value.cost })}</Lead>
    </Dialog>
  )
}
