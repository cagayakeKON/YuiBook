import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { cleanup, explainTable, type Spent, soundTable, useData } from '../../data/index.ts'
import { attempt } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Button, Dialog, Icon, Notice, Pick, toast } from '../../ui/index.ts'
import { Card, Group, Lead, Line, onPhone, rule, StatusMark } from './parts.tsx'
import { PhoneIcon } from './phone/icons.tsx'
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
export function useStored(): [Stored, () => void] {
  const [{ revision, rows }, set] = useState<{ revision: number; rows: Stored }>({ revision: 0, rows: null })
  useEffect(() => {
    let active = true
    const load = async () => {
      const result = await attempt(() => Promise.all([explainTable.sizes(), soundTable.sizes()]), { area: 'settings', level: 'warning', code: 'storage.read', visible: true })
      if (!active) return
      if (!result.ok) return set({ revision, rows: 'failed' })
      const [explains, said] = result.value
      const rows: Kept[] = [...explains.map((s) => ({ ...s, kind: 'explain' as const })), ...said.map((s) => ({ ...s, kind: 'speech' as const }))]
      set({ revision, rows })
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
          <Button testId={ids.settings.usageTidy} data-return="tidy" variant="tonal" onClick={() => tidyStored(true)}>
            {t('usage.stored.tidy')}
          </Button>
        </Line>
      </Card>
    </>
  )
}

type Scope = Awaited<ReturnType<typeof cleanup.preview>>
const Row = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  gap: '0 12px',
  alignItems: 'center',
  [onPhone]: {
    '& small': { display: 'block', marginTop: 3, fontSize: typeSize.captionSmall },
    '& > button': { minHeight: 44, marginRight: -8 },
  },
  padding: '12px 10px 12px 18px',
  background: role('paper'),
  '& b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  // 只在隔开的点那里换行，数字和单位不拆开
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums', wordBreak: 'keep-all', overflowWrap: 'anywhere' },
})
const Breakdown = styled('div')({
  fontSize: typeSize.caption,
  lineHeight: '21px',
  fontVariantNumeric: 'tabular-nums',
  color: role('on-surface-variant'),
  '& b': { display: 'block', marginTop: 3, fontSize: typeSize.headingLarge, lineHeight: '42px', fontWeight: 600, color: role('on-surface') },
  '& .bar': { display: 'flex', height: 9, borderRadius: corner.pill, overflow: 'hidden', gap: 2, marginBlock: '14px 10px' },
  '& .bar > i': { minWidth: 3 },
  '& .legend': { display: 'flex', flexWrap: 'wrap', gap: '4px 20px' },
  '& .legend > span': { display: 'flex', alignItems: 'center', gap: 6 },
  '& .legend i': { width: 9, height: 9, borderRadius: corner.pill },
})
const EmptyStorage = styled('section')({
  padding: '16px 0 24px',
  borderBottom: rule,
  display: 'grid',
  gridTemplateColumns: '46px minmax(0,1fr)',
  alignItems: 'center',
  gap: '6px 14px',
  '& > i': { gridRow: '1/3' },
  '& h3': { fontSize: typeSize.subtitle, lineHeight: '24px', fontWeight: 600 },
  '& p': { fontSize: typeSize.caption, lineHeight: '21px', color: role('on-surface-variant'), textWrap: 'pretty' },
})
const Filters = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  borderBlock: rule,
  marginBlock: '14px',
  '& > .MuiInputBase-root': { minWidth: 0, minHeight: 48, maxWidth: '60%', color: role('primary') },
  '& > .MuiInputBase-root:last-child': { flexShrink: 0, maxWidth: '48%' },
})
const Caution = styled('p')({
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  marginBottom: 18,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  textWrap: 'pretty',
  color: role('on-surface-variant'),
})
/** 手机传入筛选结果，桌面传入全部记录。总数与分项始终基于同一组字节数。 */
function storageTotals(rows: Kept[], speechColor: string) {
  const parts = KINDS.map((kind) => ({
    kind,
    size: rows.reduce((n, row) => (row.kind === kind ? n + row.bytes : n), 0),
    color: kind === 'explain' ? role('chart-3') : speechColor,
  }))
  return { parts, total: parts.reduce((n, part) => n + part.size, 0) }
}
function StoredSummary({ rows }: { rows: Kept[] }) {
  const { t } = useTranslation('settings')
  const { total, parts: all } = storageTotals(rows, role('primary'))
  const parts = all.filter(({ size }) => size > 0)
  if (!total) return null
  return (
    <Breakdown data-testid={ids.settings.storedSummary} data-bytes={total} aria-live="polite">
      {t('phone.saved.total')}
      <b>{t('usage.stored.size', { size: total })}</b>
      <div className="bar" aria-hidden="true">
        {parts.map(({ kind, size: bytes, color }) => (
          <i key={kind} style={{ flexGrow: bytes, background: color }} />
        ))}
      </div>
      <div className="legend">
        {parts.map(({ kind, size: bytes, color }) => (
          <span key={kind} data-testid={ids.settings.storedKind} data-id={kind} data-bytes={bytes}>
            <i style={{ background: color }} />
            {t(`usage.stored.${kind}.title`)} {t('usage.stored.size', { size: bytes })}
          </span>
        ))}
      </div>
    </Breakdown>
  )
}

const idOf = ({ kind, bookId }: Kept) => `${kind}/${bookId ?? ''}`
/** 整理：一本一本删。是花钱买的，所以先问一次 */
export function StoredContent({ phone = false, desktop = false }: { phone?: boolean; desktop?: boolean }) {
  const { t } = useTranslation('settings')
  const [all, look] = useStored()
  const [target, setTarget] = useState<Kept | null>(null)
  const [book, setBook] = useState('*')
  const [order, setOrder] = useState('large')
  const books = useData((s) => s.records.books)
  const signedIn = useAccount((s) => !!s.here)
  if (all === 'failed') return <ReadFailure retry={look} />
  if (phone && all?.length === 0)
    return (
      <EmptyStorage data-testid={ids.settings.storedEmpty}>
        <StatusMark>
          <PhoneIcon name="store" size={24} />
        </StatusMark>
        <h3>{t('phone.home.savedEmpty')}</h3>
        <p>{t('usage.stored.hint')}</p>
      </EmptyStorage>
    )
  const titleOf = ({ kind, bookId }: Kept) => (bookId === null ? t(`usage.stored.${kind}.rest`) : (books.get(bookId)?.title ?? t('usage.goneBook')))
  const options = [...new Map(all?.map((row) => [row.bookId ?? '-', row.bookId === null ? t('usage.noBook') : titleOf(row)] as const)).entries()].map(([value, label]) => ({ value, label }))
  const filter = options.some((o) => o.value === book) ? book : '*'
  const visible = all?.filter((s) => filter === '*' || filter === (s.bookId ?? '-')) ?? []
  const bookPicker = <Pick testId={ids.settings.storedBook} label={t('usage.stored.book')} value={filter} groups={[{ options: [{ value: '*', label: t('usage.all') }, ...options] }]} onChange={setBook} />
  const orderPicker = (
    <Pick
      testId={ids.settings.storedOrder}
      label={t('usage.stored.order')}
      value={order}
      groups={[
        {
          options: [
            { value: 'large', label: t('usage.stored.large') },
            { value: 'small', label: t('usage.stored.small') },
          ],
        },
      ]}
      onChange={setOrder}
    />
  )
  return (
    <>
      {desktop && all && (
        <div data-testid={ids.settings.storedBreakdown} style={{ marginBottom: 16 }}>
          {all.length ? <StorageSizes rows={visible} /> : <Lead>{t('desktop.empty')}</Lead>}
          {signedIn && !!all.length && <Lead>{t('phone.saved.syncNotice')}</Lead>}
        </div>
      )}
      {phone && <StoredSummary rows={visible} />}
      {(!desktop || !!all?.length) && <Lead sx={phone ? { fontSize: typeSize.captionSmall, lineHeight: '20px', mt: 3 } : undefined}>{t('usage.stored.lead')}</Lead>}
      {!!all?.length &&
        (phone ? (
          <Filters>
            {bookPicker}
            {orderPicker}
          </Filters>
        ) : (
          <Card sx={{ mb: 3, '& .MuiInputBase-root': { maxWidth: '100%' } }}>
            <Line title={t('usage.stored.book')}>{bookPicker}</Line>
            <Line title={t('usage.stored.order')}>{orderPicker}</Line>
          </Card>
        ))}
      {phone && !!all?.length && (
        <Caution>
          <Icon name="warning" size={18} />
          {t('phone.saved.syncNotice')}
        </Caution>
      )}
      {KINDS.map((kind) => {
        const mine = visible.filter((s) => s.kind === kind).sort((a, b) => (order === 'large' ? b.bytes - a.bytes : a.bytes - b.bytes))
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
                  <Button testId={ids.settings.storedRemove} color="error" data-id={idOf(s)} onClick={() => setTarget(s)}>
                    {t('usage.stored.remove')}
                  </Button>
                </Row>
              ))}
            </Card>
          </section>
        )
      })}
      {!desktop && all?.length === 0 && <Lead>{t('usage.stored.none')}</Lead>}
      {target && <RemoveDialog value={target} title={titleOf(target)} close={() => setTarget(null)} done={look} />}
    </>
  )
}
function StorageSizes({ rows }: { rows: Kept[] }) {
  const { t } = useTranslation('settings')
  const { parts, total: size } = storageTotals(rows, role('chart-1'))
  return (
    <>
      <b>{t('usage.stored.size', { size })}</b>
      {size > 0 && (
        <div aria-hidden="true" style={{ display: 'flex', height: 10, borderRadius: corner.chip, overflow: 'hidden', margin: '14px 0' }}>
          {parts.map((part) => (
            <span key={part.kind} style={{ flex: part.size, background: part.color }} />
          ))}
        </div>
      )}
      <Lead style={{ display: 'flex', gap: '4px 22px', flexWrap: 'wrap' }}>
        {parts.map((part) => (
          <span key={part.kind}>
            <i style={{ display: 'inline-block', background: part.color, width: 11, height: 11, borderRadius: corner.indicator, marginRight: 7 }} />
            {t('desktop.storageSize', { name: t(`usage.stored.${part.kind}.title`), size: part.size })}
          </span>
        ))}
      </Lead>
    </>
  )
}
function RemoveDialog({ value, title, close, done }: { value: Kept; title: string; close(): void; done(): void }) {
  const { t } = useTranslation(['settings', 'common'])
  const { here } = useAccount()
  const [scope, setScope] = useState<Scope | null>(null)
  const [failed, setFailed] = useState(false)
  const [working, setWorking] = useState(false)
  const [changed, setChanged] = useState(false)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    if (revision) setFailed(false)
    let alive = true
    const preview = async () => {
      const result = await attempt(() => cleanup.preview(value.bookId, value.kind), { area: 'settings', level: 'warning', code: 'storage.read' })
      if (!alive) return
      if (!result.ok) return setFailed(true)
      setScope(result.value)
      setChanged(result.value.count !== value.count || result.value.cost !== value.cost)
    }
    void preview()
    return () => {
      alive = false
    }
  }, [value, revision])
  const remove = async () => {
    if (working || !scope || !scope.count) return
    setWorking(true)
    const result = await attempt(() => cleanup.clear(value.bookId, value.kind, scope), { area: 'settings', level: 'error', code: 'storage.cleanup', message: t('usage.stored.failed') })
    setWorking(false)
    if (!result.ok) {
      setScope(null)
      setFailed(true)
      return
    }
    if (result.value) {
      setChanged(true)
      setScope(result.value)
      return
    }
    toast(t(here ? 'usage.stored.pending' : 'usage.stored.removed'))
    close()
    done()
  }
  const cancel = () => {
    if (working) return
    close()
    if (changed) done()
  }
  return (
    <Dialog
      testId={ids.settings.storedDialog}
      size="small"
      open
      title={t(`usage.stored.${value.kind}.askTitle`, { title })}
      onClose={cancel}
      onSubmit={() => void remove()}
      actions={
        <>
          <Button testId={ids.settings.storedCancel} disabled={working} onClick={cancel}>
            {t('common:action.cancel')}
          </Button>
          {failed ? (
            <Button
              testId={ids.settings.storedRetry}
              onClick={() => {
                setFailed(false)
                refresh(revision + 1)
              }}
            >
              {t('common:action.retry')}
            </Button>
          ) : (
            <Button testId={ids.settings.storedSubmit} variant="filled" color="error" type="submit" busy={working} disabled={working || !scope?.count}>
              {t('usage.stored.remove')}
            </Button>
          )}
        </>
      }
    >
      <Lead sx={{ overflowWrap: 'anywhere' }}>{here ? t('usage.stored.signed', { email: here.email }) : t('usage.stored.guest')}</Lead>
      {failed ? (
        <Lead role="alert">{t('usage.stored.unchecked')}</Lead>
      ) : !scope ? (
        <Lead role="status">{t('usage.stored.checking')}</Lead>
      ) : (
        <>
          {changed && <Lead role="alert">{t(scope.count ? 'usage.stored.changed' : 'usage.stored.none')}</Lead>}
          <Lead>{t('usage.stored.scope', { count: scope.count, cost: scope.cost })}</Lead>
          {value.kind === 'explain' && value.bookId === null && <Lead>{t('usage.stored.related', { count: scope.pictures })}</Lead>}
          <Lead>{t('usage.stored.keep')}</Lead>
        </>
      )}
    </Dialog>
  )
}
