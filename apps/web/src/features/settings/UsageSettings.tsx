import { styled } from '@mui/material/styles'
import { Fragment, lazy, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { dateOf, type Measure, type ModelUse, measureOf, PARTS, reportOf, SPANS, type Span, type Spent, useData } from '../../data/index.ts'
import { useSync } from '../../data/sync/index.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { clock } from '../../engine/time.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Button, FootNote, Icon, Pressable, Segmented } from '../../ui/index.ts'
import { Card, Group, onPhone, rule } from './parts.tsx'
import { ReadFailure, StoredCard } from './StoredContent.tsx'
import { tidyStored } from './store.ts'
import { useModelName, useNumbers, type useUsage } from './useUsage.ts'

const StackedBars = lazy(() => import('../../ui/Chart.tsx'))
const COLORS: Record<ModelUse, string> = { speech: role('chart-1'), hear: role('chart-2'), text: role('chart-3'), decide: role('chart-4') }

const Top = styled('div')({
  [onPhone]: {
    gap: 8,
    '& > .MuiToggleButtonGroup-root': { flex: 'auto', background: `color-mix(in srgb, ${role('primary-container')} 42%, transparent)` },
    '& .MuiToggleButton-root.MuiToggleButtonGroup-grouped': { minWidth: 44, paddingInline: 7, fontSize: typeSize.captionSmall },
  },
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: '8px 16px',
})
const Total = styled('div')({
  [onPhone]: {
    margin: '8px 0 4px',
    '& .what': { color: role('on-surface-variant'), fontWeight: 500 },
    '& b': { fontWeight: 600, fontSize: typeSize.headingLarge, lineHeight: '42px' },
    '&[data-blank]': { marginTop: 0 },
  },
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: '2px 16px',
  margin: '12px 0 8px',
  '&[data-blank]': { marginTop: -8, '& > .what': { minHeight: 32 } },
  // 换图和表格的按钮跟着这一行，下面的数字多长都不会把它挤走
  '& .what': { flex: '1 0 100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, minHeight: 44, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), '& > button:last-child': { marginLeft: 'auto', marginRight: -10 } },
  '& b': { fontSize: typeSize.displaySmall, lineHeight: '44px', fontWeight: 500, letterSpacing: '-.01em', fontVariantNumeric: 'tabular-nums' },
  '& small': { fontSize: typeSize.caption, lineHeight: '22px', paddingBottom: 6, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
/** 图下面的一段：模型、书、存着的 */
const Part = styled('section')({ marginTop: 28 })
const Plot = styled('div')({ minHeight: 220 })
/** 算的是哪几天、哪些设备。日期只在中间换行 */
const Scope = styled('div')({
  [onPhone]: { marginBottom: 10, '& > button': { minHeight: 44 } },
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '0 16px',
  '& > div': { flex: '1 1 200px', minWidth: 0 },
  '& span': { whiteSpace: 'nowrap' },
  '& > button': { marginInline: -10 },
})
const Quiet = styled('div')({
  [onPhone]: {
    background: 'transparent',
    borderRadius: 0,
    borderTop: rule,
    padding: '40px 10px 28px',
    gap: 9,
    '& > i': { display: 'grid', placeItems: 'center', width: 48, height: 48, borderRadius: corner.pill, background: role('primary-container'), color: role('on-primary-container'), marginBottom: 4 },
    '& > b': { fontWeight: 600 },
  },
  display: 'grid',
  placeContent: 'center',
  justifyItems: 'center',
  gap: 12,
  minHeight: 220,
  padding: 24,
  marginTop: 16,
  borderRadius: radius.field,
  background: role('paper'),
  color: role('on-surface-variant'),
  fontSize: typeSize.bodySmall,
  lineHeight: '24px',
  textAlign: 'center',
  textWrap: 'balance',
  '& > b': { fontSize: typeSize.subtitle, lineHeight: '26px', fontWeight: 500, color: role('on-surface') },
  '& > span': { maxWidth: '32em' },
})
const Uses = styled('div')({
  [onPhone]: {
    '& > button': { padding: '10px 12px', gap: '3px 6px', background: `color-mix(in srgb, ${role('primary-container')} 22%, ${role('paper')})`, borderRadius: corner.control },
    '& > button[aria-pressed=true]': { background: role('primary-container'), boxShadow: `inset 0 0 0 1.5px ${role('primary')}`, color: role('on-primary-container') },
    '& i': { width: 9, height: 9, borderRadius: '50%' },
  },
  display: 'grid',
  gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
  gap: 8,
  marginTop: 12,
  '& > button': { display: 'grid', gridTemplateColumns: '12px minmax(0,1fr)', alignItems: 'center', gap: '2px 10px', minHeight: 64, padding: '10px 14px', borderRadius: radius.field, background: role('paper') },
  '& > button[aria-pressed=true]': { background: role('secondary-container'), color: role('on-secondary-container'), '& small': { color: 'inherit' } },
  '& i': { width: 12, height: 12, borderRadius: corner.joint },
  '& small': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  // 放不下时在数字和单位之间折行，不切掉
  '& b': { gridColumn: 2, fontSize: typeSize.bodyLarge, lineHeight: '24px', fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  '@container pane (min-width:640px)': { gridTemplateColumns: 'repeat(4,1fr)' },
})
const Row = styled('div')({
  [onPhone]: { '& > .line': { height: 5, background: role('surface-container') } },
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  gap: '2px 16px',
  alignItems: 'baseline',
  padding: '14px 18px',
  background: role('paper'),
  '& > span': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere' },
  '@container pane (max-width:360px)': { gridTemplateColumns: 'minmax(0,1fr)' },
  '& > b': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  '& > small': { gridColumn: '1/-1', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& > .line': { gridColumn: '1/-1', height: 8, marginTop: 4, borderRadius: corner.joint, '& > i': { display: 'block', height: '100%', minWidth: 4, borderRadius: corner.joint, background: role('primary') } },
})
/** 窄屏先显示日期和总计，选中日期后在下一行读每项用量。 */
const Table = styled('div')({
  maxHeight: 360,
  marginTop: 12,
  '& tr.detail': { display: 'none' },
  '@container pane (max-width:660px)': {
    '& tr > :nth-child(n+3)': { display: 'none' },
    '& tr > :nth-child(2)': { paddingRight: 18 },
    '& tr.detail': { display: 'table-row', '& td': { padding: '8px 18px', whiteSpace: 'normal' } },
    '& tr.detail div': { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  },
  overflow: 'auto',
  borderRadius: radius.field,
  background: role('paper'),
  scrollbarWidth: 'thin',
  '& table': { width: '100%', borderCollapse: 'collapse', fontSize: typeSize.caption, lineHeight: '20px', fontVariantNumeric: 'tabular-nums' },
  '& :is(th,td)': { padding: '0 6px', height: 44, '@container pane (min-width:560px)': { padding: '0 16px' }, textAlign: 'right', fontWeight: 400, whiteSpace: 'nowrap' },
  '& tr > :first-of-type': { position: 'sticky', left: 0, background: 'inherit', textAlign: 'left', paddingLeft: 6 },
  '& tbody tr': { background: role('paper') },
  '& tr > :last-child': { paddingRight: 16 },
  '& thead th': { position: 'sticky', top: 0, zIndex: 1, background: role('surface-container-high'), color: role('on-surface-variant'), fontWeight: 500 },
  '& thead tr > :first-of-type': { paddingLeft: 18, background: role('surface-container-high'), zIndex: 2 },
  '& tbody tr + tr': { borderTop: `1px solid ${role('outline-variant')}` },
  '& tbody tr[data-chosen]': { background: role('secondary-container'), color: role('on-secondary-container') },
})
const Day = styled(Pressable)({ '&&': { display: 'flex', alignItems: 'center', minHeight: 44, padding: '0 12px', borderRadius: radius.small } })

/** 图的位置上没有图时说清楚是哪一种：从来没有用过，用过但没有花钱，这段时间没有用。读不到记录是另一个画面 */
function Nothing({ blank, free, onTokens }: { blank: boolean; free: number; onTokens(): void }) {
  const { t } = useTranslation('settings')
  if (blank)
    return (
      <Quiet data-testid={ids.settings.usageEmpty} data-state="empty">
        <i>
          <Icon name="chart" size={28} />
        </i>
        <b>{t('summary.unused')}</b>
        <span>{t('usage.empty')}</span>
      </Quiet>
    )
  return (
    <Quiet data-testid={ids.settings.usageEmpty} data-state={free ? 'free' : 'none'}>
      <i>
        <Icon name="chart" size={28} />
      </i>
      <span>{free ? t('usage.free', { count: free }) : t('usage.nothing')}</span>
      {free > 0 && (
        <Button testId={ids.settings.usageTokens} variant="tonal" onClick={onTokens}>
          {t('usage.seeTokens')}
        </Button>
      )}
    </Quiet>
  )
}

/** 花了多少钱、用了多少 token。每种用途一个颜色，点一天或一种用途，数字跟着变 */
export function UsageSettings({ usage, desktop = false, active = true }: { usage: ReturnType<typeof useUsage>; desktop?: boolean; active?: boolean }) {
  const { t } = useTranslation(['settings', 'common'])
  const { rows, failed, retry } = usage
  const num = useNumbers()
  const nameOf = useModelName()
  const books = useData((s) => s.records.books)
  const connection = useStore(openrouter.connection)
  const [by, setBy] = useState<Measure>('money')
  const [span, setSpan] = useState<Span>('month')
  const [use, setUse] = useState<ModelUse | null>(null)
  const [slot, setSlot] = useState<string | null>(null)
  const [table, setTable] = useState(false)
  const { now } = usage
  const here = useAccount((s) => s.here)
  const { at, trouble, waiting } = useSync()
  const report = useMemo(() => rows && reportOf(rows, { span, by, use, slot, now }), [rows, span, by, use, slot, now])
  // 进入整理页时保留筛选条件。返回时重新读取已存内容，避免沿用删除前的统计。
  if (!active) return null
  if (failed) return <ReadFailure retry={retry} usage />
  if (!rows || !report) return null
  /** 一次都没有用过：画面和平时一样，图的位置写明以后这里有什么。没有东西可以换着看，就不放那些开关 */
  const blank = !rows.length
  const monthly = span === 'year'
  const { total, uses, models, slots, parts } = report
  const value = (s: Spent) => (by === 'money' ? num.money(s.cost) : t('usage.count', { count: measureOf(s, by) }))
  const show = (n: number) => (by === 'money' ? num.money(n) : `${num.full(n)} ${t('usage.tokens')}`)
  /** 估的前面写“约” */
  const rough = (s: Spent, text: string) => (s.guessed > 0 ? t('usage.about', { value: text }) : text)
  // 语音识别没有 token，按 token 看时不放进图里
  const shown = PARTS.filter((u) => (use ? u === use : by === 'money' || u !== 'hear')).map((u) => ({ id: u, label: t(`usage.part.${u}`), color: COLORS[u], values: parts[u] }))
  /** 表格里不写一次都没有用过的 */
  const columns = shown.filter((p) => p.values.some((n) => n > 0))
  const some = columns.length > 0
  const days = slots.map((id) => ({ id, tick: num.tick(dateOf(id), monthly), title: num.title(dateOf(id), monthly) }))
  const what = slot ? num.title(dateOf(slot), monthly) : t(`usage.recent.${span}`)
  const most = Math.max(...report.books.map((b) => measureOf(b, by)), Number.MIN_VALUE)
  const from = days[0]?.title
  const to = days.at(-1)?.title
  const titleOf = (id: string | null) => (id === null ? t('usage.noBook') : (books.get(id)?.title ?? t('usage.goneBook')))
  const choose = (id: string) => setSlot((old) => (old === id ? null : id))
  return (
    <>
      {!blank && (
        <Top>
          <Segmented
            testId={ids.settings.usageBy}
            label={t('usage.by')}
            value={by}
            options={(['money', 'tokens'] as const).map((v) => ({ value: v, label: t(`usage.${v}`) }))}
            onChange={(v) => {
              setBy(v)
              if (v === 'tokens' && use === 'hear') setUse(null)
            }}
          />
          <Segmented
            testId={ids.settings.usageSpan}
            label={t('usage.span')}
            value={span}
            options={SPANS.map((v) => ({ value: v, label: t(`usage.${v}`) }))}
            onChange={(v) => {
              setSpan(v)
              setSlot(null)
            }}
          />
        </Top>
      )}
      <Total data-blank={blank ? '' : undefined}>
        <span className="what">
          {use ? t('usage.only', { what, part: t(`usage.part.${use}`) }) : what}
          {slot && (
            <Button testId={ids.settings.usageAll} size="small" onClick={() => setSlot(null)}>
              {t('usage.all')}
            </Button>
          )}
          {some && (
            <Button testId={ids.settings.usageTable} size="small" onClick={() => setTable(!table)}>
              {t(table ? 'usage.toChart' : 'usage.toTable')}
            </Button>
          )}
        </span>
        <b data-testid={ids.settings.usageTotal}>{rough(total, value(total))}</b>
        {by === 'tokens' && (
          <small>
            {t('usage.tokens')} · {t('usage.inOut', { input: total.input, output: total.output })}
          </small>
        )}
      </Total>
      {desktop && measureOf(total, by) > 0 && (
        <div data-testid={ids.settings.usageBreakdown} aria-hidden="true" style={{ display: 'flex', height: 10, borderRadius: corner.chip, overflow: 'hidden', margin: '14px 0' }}>
          {shown.map((part) => (
            <span key={part.id} style={{ flex: measureOf(uses[part.id], by), background: part.color }} />
          ))}
        </div>
      )}
      <Scope>
        <div>
          {!slot && (
            <FootNote>
              <span>{from}</span> – <span>{to}</span>
            </FootNote>
          )}
          <FootNote>{here ? (at ? t('usage.sync', { date: new Date(at), count: waiting }) : t('usage.syncPending')) : t('usage.local')}</FootNote>
          {here && trouble && <FootNote>{t('usage.offline')}</FootNote>}
        </div>
        {!blank && (
          <Button testId={ids.settings.storedShortcut} data-return="stored:usage" size="small" onClick={() => tidyStored(true)}>
            {t('usage.stored.title')}
          </Button>
        )}
      </Scope>
      {some && <FootNote sx={{ mb: 1 }}>{t(table ? 'usage.tableHelp' : 'usage.chartHelp')}</FootNote>}
      {table && some ? (
        <Table tabIndex={0} role="region" aria-label={t('usage.table')} data-testid={ids.settings.usageTableBox}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t(monthly ? 'usage.monthHead' : 'usage.dayHead')}</th>
                {columns.length > 1 && <th scope="col">{t('usage.sum')}</th>}
                {columns.map((p) => (
                  <th key={p.id} scope="col">
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days
                .map((d, i) => ({ ...d, values: columns.map((p) => p.values[i] ?? 0) }))
                .reverse()
                .map((d) => (
                  <Fragment key={d.id}>
                    <tr data-chosen={slot === d.id ? '' : undefined}>
                      <td>
                        <Day data-testid={ids.settings.usageDay} data-id={d.id} aria-pressed={slot === d.id} onClick={() => choose(d.id)}>
                          {d.tick}
                        </Day>
                      </td>
                      {columns.length > 1 && <td>{show(d.values.reduce((a, b) => a + b, 0))}</td>}
                      {d.values.map((v, i) => (
                        <td key={columns[i]?.id}>{v ? show(v) : '–'}</td>
                      ))}
                    </tr>
                    {slot === d.id && columns.length > 1 && (
                      <tr className="detail">
                        <td colSpan={2}>
                          {columns.map((p, i) => (
                            <div key={p.id}>
                              <span>{p.label}</span>
                              <span>{show(d.values[i] ?? 0)}</span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
            </tbody>
          </table>
        </Table>
      ) : some ? (
        <Plot>
          <Suspense>
            <StackedBars testId={ids.settings.usageChart} label={t('usage.chart', { what: t(`usage.recent.${span}`), list: shown.map((p) => p.label) })} parts={shown} slots={days} tick={by === 'money' ? num.scale : num.short} format={show} chosen={slot} onChoose={choose} onSlide={setSlot} />
          </Suspense>
        </Plot>
      ) : (
        <Nothing blank={blank} free={by === 'money' ? total.requests : 0} onTokens={() => setBy('tokens')} />
      )}
      {!blank && (
        <Uses>
          {PARTS.map((u) => {
            const heard = by === 'tokens' && u === 'hear'
            return (
              <Pressable key={u} data-testid={ids.settings.usageUse} data-id={u} aria-pressed={use === u} disabled={heard} onClick={() => setUse(use === u ? null : u)}>
                <i style={{ background: COLORS[u] }} />
                <small>
                  {t(`usage.part.${u}`)}
                  {by === 'tokens' && ` · ${t(heard ? 'usage.duration' : 'usage.tokens')}`}
                </small>
                <b>{heard ? (uses[u].seconds ? clock(uses[u].seconds) : '–') : by === 'money' ? num.money(uses[u].cost) : num.full(measureOf(uses[u], by))}</b>
              </Pressable>
            )
          })}
        </Uses>
      )}
      {by === 'tokens' && uses.hear.seconds > 0 && <FootNote sx={{ mt: 2 }}>{t('usage.noTokens')}</FootNote>}
      {models.length > 0 && (
        <Part>
          <Group>{t('usage.models')}</Group>
          <Card>
            {models.map((m) => (
              <Row key={`${m.use} ${m.model}`} data-testid={ids.settings.usageModel} data-id={m.model}>
                <span>{nameOf(m.use, m.model)}</span>
                <b>{by === 'tokens' ? (m.use === 'hear' ? clock(m.seconds) : show(measureOf(m, by))) : rough(m, value(m))}</b>
                <small>{m.use === 'hear' ? t('usage.heard', { count: m.requests, time: clock(m.seconds) }) : t('usage.asked', { count: m.requests, input: m.input, output: m.output })}</small>
              </Row>
            ))}
          </Card>
        </Part>
      )}
      {report.books.length > 0 && (
        <Part>
          <Group>{t('usage.books')}</Group>
          <Card>
            {report.books.map((b) => (
              <Row key={b.bookId} data-testid={ids.settings.usageBook} data-id={b.bookId ?? ''}>
                <span>{titleOf(b.bookId)}</span>
                <b>{by === 'tokens' ? show(measureOf(b, by)) : rough(b, value(b))}</b>
                <span className="line">
                  <i style={{ width: `${(measureOf(b, by) / most) * 100}%` }} />
                </span>
              </Row>
            ))}
          </Card>
        </Part>
      )}
      <Part>
        <StoredCard saved={uses.speech} />
      </Part>
      {keyStatus(connection) === 'ready' && typeof connection.usage?.month === 'number' && <FootNote sx={{ mt: 4 }}>{t('usage.own', { cost: connection.usage.month })}</FootNote>}
    </>
  )
}
