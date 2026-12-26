import { styled } from '@mui/material/styles'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccount } from '../../data/account.ts'
import { diagnostics, LOG_LIMIT, logLevels } from '../../diagnostics.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Segmented } from '../../ui/index.ts'
import { LogCopy, useLogDetails } from '../../ui/LogCopy.tsx'

/** 设置入口只提醒尚未查看的错误，查看历史不改变日志本身。 */
export function useLogStatus(empty: string, open = true) {
  const { t } = useTranslation('settings')
  const unread = useSyncExternalStore(diagnostics.subscribe, () => (open ? diagnostics.unreadErrors() : null))
  if (unread) return { text: t('logs.newErrors', { count: unread }), bad: true }
  return { text: unread === null ? empty : t('logs.noNew'), bad: false }
}

const Toolbar = styled('div')({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 6,
  marginBottom: 12,
  '& > span': { flex: '1 1 100px', display: 'flex', alignItems: 'center', gap: 7, lineHeight: '20px', fontSize: typeSize.caption, color: role('on-surface-variant') },
  '& > span > svg': { flex: 'none', color: role('primary') },
  '& > span[data-errors] > svg': { color: role('error') },
  '& > button': { minHeight: 44 },
  '& > button:last-of-type': { paddingInline: 15 },
})
const LevelControl = styled('div')({
  display: 'grid',
  gap: 7,
  marginBottom: 12,
  '& > span': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > [role=group]': { display: 'flex', width: '100%' },
  '& button': { flex: 1, minHeight: 42, paddingInline: 6, fontSize: typeSize.captionSmall },
})
const Terminal = styled('section')({
  background: '#14191f',
  color: '#e2e9ef',
  borderRadius: corner.panel,
  overflow: 'hidden',
  position: 'relative',
  colorScheme: 'dark',
  '& > header': {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    padding: '0 15px',
    minHeight: 44,
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
    color: '#bcc8d5',
    background: '#202730',
  },
  '& > header b': { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500, color: '#f1f6fa' },
  '& > header b::before': { content: '""', width: 7, height: 7, borderRadius: '50%', background: '#65d8a1', flex: 'none' },
  '& > button': { position: 'absolute', bottom: 12, right: 14, background: '#cde6ff', color: '#103456', boxShadow: '0 2px 12px #0006', minHeight: 44, '&:hover': { background: '#e1efff' } },
})
const Output = styled('div')({
  height: 'clamp(220px, 49dvh, 488px)',
  overflow: 'auto',
  padding: '12px 14px 18px',
  overscrollBehavior: 'contain',
  scrollPaddingBlock: 12,
  scrollbarWidth: 'thin',
  scrollbarColor: '#647386 transparent',
  userSelect: 'text',
  WebkitUserSelect: 'text',
  fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, "Roboto Mono", monospace',
  fontSize: typeSize.captionSmall,
  lineHeight: '21px',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  direction: 'ltr',
  textAlign: 'left',
  '&:focus-visible': { outline: '2px solid #92c6ff', outlineOffset: -2 },
  '& ::selection': { background: '#346292', color: '#fff' },
  '& [data-date]': { color: '#aebccc', display: 'flex', alignItems: 'center', gap: 10, fontSize: typeSize.labelSmall, margin: '14px 0 5px' },
  '& [data-level]:first-of-type [data-date]': { marginTop: 0 },
  '& [data-date]::after': { content: '""', height: 1, flex: 1, background: '#34404b' },
  '& time': { color: '#a5b6c9' },
  '& strong': { fontWeight: 600, color: '#80cef9' },
  '& [data-level=warning] strong': { color: '#ffd183' },
  '& [data-level=error] strong, & [data-level=critical] strong': { color: '#ff999b' },
  '& [data-level]': { paddingBlock: 2 },
  '& [data-level=error], & [data-level=critical]': { color: '#ffd7d6' },
  '& em': { display: 'block', fontStyle: 'normal', color: '#b9c6d5', textAlign: 'center', paddingBlock: 36 },
  '@media(max-width:599.95px)': { height: 'clamp(190px, calc(100dvh - 440px), 70dvh)', paddingInline: 12, fontSize: typeSize.labelSmall, lineHeight: '20px' },
})
const Details = styled('div')({
  fontSize: typeSize.caption,
  lineHeight: '21px',
  color: role('on-surface-variant'),
  marginTop: 12,
  overflowWrap: 'anywhere',
  '& p': { margin: '4px 0' },
  '& b': { fontWeight: 500, color: role('on-surface') },
  '& [role=status]': { color: role('error') },
})

type Scope = ReturnType<typeof diagnostics.summary>
/** 只挂载当前可读的一段。往上翻到开头自动补前一段，复制包括当前级别下的全部记录。 */
function ConsoleLines({ scope }: { scope: Scope }) {
  const { t } = useTranslation(['settings', 'common'])
  const details = useLogDetails()
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [paused, setPaused] = useState(false)
  const [offset, setOffset] = useState<number | null>(null)
  const start = Math.min(offset ?? scope.count, Math.max(0, scope.count - 250))
  const previous = useRef<{ height: number; top: number } | null>(null)
  const latest = () => {
    const el = box.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    follow.current = true
    setPaused(false)
    setOffset(null)
  }
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (previous.current) {
      el.scrollTop = previous.current.top + el.scrollHeight - previous.current.height
      previous.current = null
    } else if (follow.current && (window.getSelection()?.isCollapsed || !el.contains(window.getSelection()?.anchorNode ?? null))) {
      el.scrollTop = el.scrollHeight
    }
  })
  const scroll = () => {
    const el = box.current
    if (!el) return
    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20
    setPaused(!follow.current)
    setOffset(follow.current ? null : start)
    if (!follow.current && el.scrollTop < 80 && start > 0 && !previous.current) {
      previous.current = { height: el.scrollHeight, top: el.scrollTop }
      setOffset(Math.max(0, start - 250))
    }
  }
  return (
    <Terminal>
      <header>
        <b>{t('logs.live')}</b>
        <span>{t('logs.scope', { count: scope.count, limit: LOG_LIMIT })}</span>
      </header>
      <Output ref={box} role="log" aria-label={t('common:diagnostics.title')} aria-live="off" tabIndex={0} data-testid={ids.settings.logConsole} onScroll={scroll}>
        {!scope.count && <em>{t('logs.empty')}</em>}
        {scope.lines.slice(start).map((line, i, lines) => {
          const { date, time } = line
          return (
            <div key={line.id} data-level={line.level}>
              {date !== lines[i - 1]?.date && <div data-date="">{date}</div>}
              <time>{time}</time>
              {'  '}
              <strong>{line.level.toUpperCase()}</strong>
              {'  '}
              {details(line)}
            </div>
          )
        })}
      </Output>
      {paused && (
        <Button testId={ids.settings.logLatest} icon="chevronDown" onClick={latest}>
          {t('logs.latest')}
        </Button>
      )}
    </Terminal>
  )
}

/** 日志页只读清洗后的当前空间快照。合并同一帧中的通知，避免连续写入反复排版。 */
export function Diagnostics() {
  const { t, i18n } = useTranslation(['settings', 'common'])
  const here = useAccount((s) => s.here)
  const [scope, setScope] = useState(diagnostics.summary)
  const refresh = () => setScope(diagnostics.summary())
  useEffect(() => {
    let frame = 0
    const unsubscribe = diagnostics.subscribe(() => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          setScope(diagnostics.summary())
        })
    })
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [])
  useEffect(() => scope.markSeen(), [scope])
  const { count, errors, first, last, lastError, temporary } = scope
  const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short' })
  return (
    <>
      <LevelControl>
        <span>
          {t('logs.level')} · {t(`logs.${scope.level}`)}
        </span>
        <Segmented testId={ids.settings.logLevel} label={t('logs.level')} value={scope.level} onChange={diagnostics.setLevel} options={logLevels.map((value) => ({ value, label: value.toUpperCase() }))} />
      </LevelControl>
      <Toolbar data-testid={ids.settings.logSummary} data-count={count}>
        <span data-errors={errors || undefined}>
          <Icon name={errors ? 'warning' : 'check'} size={19} />
          {errors ? t('logs.errors', { count: errors }) : t('logs.none')}
        </span>
        <IconButton testId={ids.settings.logRefresh} label={t('logs.refresh')} icon="retry" iconSize={20} onClick={refresh} />
        <LogCopy copyText={copyText} key={scope.level} lines={scope.lines} />
      </Toolbar>
      <ConsoleLines key={scope.level} scope={scope} />
      <Details>
        {temporary && (
          <p role="status">
            <b>{t('logs.unsaved')}</b> · {t('logs.temporary')}
          </p>
        )}
        {lastError && (
          <p>
            <b>{t('logs.recent')}</b> {lastError.code} · {format.format(lastError.time)}
          </p>
        )}
        {first !== undefined && last !== undefined && (
          <p>
            <b>{t('logs.span')}</b> {format.formatRange(first, last)}
          </p>
        )}
        <p>
          <b>{t('logs.profile')}</b> {here?.email ?? t('logs.guest')}
        </p>
        <p>{t('common:diagnostics.detail')}</p>
      </Details>
    </>
  )
}
