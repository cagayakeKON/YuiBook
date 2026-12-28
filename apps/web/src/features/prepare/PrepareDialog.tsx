import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, cloud, firstChapter, getData, loadAround, positionOf, type Settings, setSettings, useData, useSettings } from '../../data/index.ts'
import { explainCost, priceOf, secondsFor, startExplain } from '../../engine/explain/index.ts'
import { modelFor } from '../../engine/models.ts'
import { measuredPercent, queue } from '../../engine/queue/index.ts'
import { confirmSpeech, hourCost, startSpeech, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { background, fallback } from '../../errors.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { hasNativeAiQueue, isDesktop } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { ActionMenu, BookText, Button, CheckRow, Dialog, FootNote, Icon, IconButton, Notice, RadioGroup, RadioOption, Ring, ToggleChip, toast, useMenu } from '../../ui/index.ts'
import { useConnected, useExplanationProgress } from '../explain/index.ts'
import { openJobs } from '../jobs/index.ts'
import { useSpokenProgress, useVoiceLabel } from '../player/index.ts'
import { openSettings } from '../settings/index.ts'
import { costOf, type Kind, type Row, rowsOf, secondsOf, todoIn, workOf } from './plan.ts'
import { dialog, type Prepare } from './store.ts'

const Section = styled('section')(({ theme }) => ({
  marginTop: 24,
  '& > header': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 4, '& > h3': { flex: '1 0 auto', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant') } },
  '& .quick': { display: 'flex', flexWrap: 'wrap', gap: 8, [theme.breakpoints.down('sm')]: { order: 1, width: '100%', marginBottom: 6 } },
}))
/** 章多的时候只在这里面滚，上下的都还看得见 */
const Chapters = styled('ul')({ maxHeight: 'min(320px,32dvh)', overflow: 'hidden auto', scrollbarWidth: 'thin', borderRadius: radius.field, background: role('surface-container'), '& > li + li': { borderTop: `1px solid ${role('outline-variant')}` }, '& > li > label': { borderRadius: 0 } })
const Actions = styled('div')({
  width: '100%',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'flex-end',
  '& > button': { minHeight: 44, height: 'auto', maxWidth: '100%', whiteSpace: 'normal', paddingInline: 12 },
  '& > .MuiButton-filled': { minWidth: 72, paddingInline: 20 },
  gap: 8,
})
const Sum = styled('p')({
  flex: '1 1 270px',
  minWidth: 0,
  overflowWrap: 'anywhere',
  '@media (max-width:560px)': { flexBasis: '100%' },
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  '& > span': { display: 'block', textWrap: 'pretty' },
  '& > b': { display: 'block', textWrap: 'balance', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, color: role('on-surface') },
})

/** 提前准备几章：解释、朗读，哪几章，快还是省，一共多少钱。点了开始才花钱 */
export function PrepareDialog() {
  const { value, session } = dialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  return book && value ? <Form key={session} book={book} value={value} /> : null
}
/** 每个字、每小时多少美元。取到以前是空的 */
function usePrices() {
  const [now, set] = useState<{ explain: Awaited<ReturnType<typeof explainCost>>; hour: number | null } | null>(null)
  useEffect(() => {
    let here = true
    const none = { letter: null, flex: false }
    const optional = { area: 'usage', level: 'warning', code: 'ai.optional' } as const
    void Promise.all([fallback(explainCost, none, optional), fallback(hourCost, null, optional)]).then(([explain, hour]) => here && set({ explain, hour }))
    return () => {
      here = false
    }
  }, [])
  return now
}

function Form({ book, value }: { book: Book; value: Prepare }) {
  const { t } = useTranslation(['prepare', 'common'])
  const { open } = dialog.use()
  const titleOf = useChapterTitle()
  const connected = useConnected()
  const voiceLabel = useVoiceLabel()
  const menu = useMenu()
  const [speed, setSpeed] = useState(() => useSettings.getState().prepareSpeed)
  const voice = voiceOf(book)
  const language = nativeLanguages.find((n) => n.code === book.record.explainLang)?.label ?? book.record.explainLang
  const explained = useExplanationProgress(book)
  const spoken = useSpokenProgress(book.id, voice)
  const jobs = useStore(queue.jobs)
  const prices = usePrices()
  const [want, setWant] = useState<Record<Kind, boolean>>({ explain: value.kind !== 'speech', speech: value.kind === 'speech' })
  /** 整章重新做哪一样，从什么时候起的才算新的 */
  const [again, setAgain] = useState<{ kind: Kind; since: number } | null>(null)
  const [anchor] = useState(() => book.chapters.find((c) => c.id === value.chapterId) ?? book.chapters[book.sentences[Math.max(0, positionOf(getData(), book))]?.chapter ?? -1] ?? firstChapter(book))
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(anchor ? [anchor.id] : []))
  // 从书架打开时，正文还没有读进来，别的设备做好的也还没有拿来，数不准
  useEffect(() => {
    void background(() => cloud.freshen(book.id), { area: 'sync', level: 'warning', code: 'sync.failed', recovering: true })
    if (anchor) void background(() => loadAround(book.id, anchor.index), { area: 'reader', level: 'warning', code: 'reader.chapter', recovering: true })
  }, [book.id, anchor])

  const kinds: Kind[] = again ? [again.kind] : (['explain', 'speech'] as const).filter((k) => want[k])
  const pending = connected === null || (kinds.includes('explain') && (!explained || !!book.explanationState)) || (kinds.includes('speech') && !spoken)
  const rows = useMemo(() => rowsOf(book, { explained: explained ?? new Set(), spoken: spoken ?? new Set() }, jobs, again?.kind), [book, explained, spoken, jobs, again])
  const can = (r: Row) => todoIn(r, kinds).length > 0
  const picked = rows.filter((r) => chosen.has(r.chapter.id) && can(r))
  const { count, explain, speech } = workOf(picked, kinds)
  const flex = prices?.explain.flex ?? true
  const pace: Settings['prepareSpeed'] = flex ? speed : 'fast'
  const cost = (at: Settings['prepareSpeed']) => prices && priceOf(explain.letters, prices.explain.letter, at)
  const minutes = Math.ceil(picked.reduce((n, r) => n + (todoIn(r, kinds).includes('explain') ? secondsFor(r.explain.left) : 0), 0) / 60)
  const seconds = secondsOf(book, speech)
  const { total, parts } = costOf({
    explain: explain.left ? cost(pace) : 0,
    speech: !speech.left ? 0 : prices && prices.hour !== null ? (prices.hour * seconds) / 3600 : null,
  })
  const money = (dollars: number | null) => (dollars === null ? t(prices ? 'cost.unknown' : 'cost.asking') : t('cost.about', { cost: Math.max(0.001, dollars) }))

  const listed = rows.map((r) => r.chapter)
  const quick = [
    { id: 'here', list: listed.filter((c) => c.id === anchor?.id) },
    { id: 'onward', list: listed.filter((c) => c.index >= (anchor?.index ?? 0)) },
    { id: 'all', list: listed },
  ].filter(({ id, list }) => id !== 'onward' || list.length < listed.length) as { id: 'here' | 'onward' | 'all'; list: typeof listed }[]
  const toggle = (id: string, on: boolean) => setChosen((old) => new Set(on ? [...old, id] : [...old].filter((x) => x !== id)))
  const { t: tasks } = useTranslation('jobs')
  const says = (r: Row): string => {
    if (!r.chapter.done) return t('row.preparing')
    return kinds
      .map((k) => {
        const job = r.jobs[k]
        if (job) {
          const percent = measuredPercent(job)
          const paused = job.state === 'paused' || job.state === 'failed' || !!job.error
          const kind = t(`kind.${k}`)
          return percent === null ? t('row.activity', { kind, state: tasks(paused ? 'short.stopped' : job.state === 'waiting' ? 'queued' : 'processing') }) : t(paused ? 'row.stopped' : 'row.busy', { kind, percent })
        }
        const n = r[k]
        if (!n) return t('row.recording')
        return n.left ? t(again ? 'row.again' : 'row.left', { kind: t(`kind.${k}`), count: n.left }) : t('row.ready', { kind: t(`kind.${k}`) })
      })
      .join(t('row.and'))
  }
  const start = () => {
    if (pending || !connected || !prices || !picked.length || getData().records.books.get(book.id)?.explainLang !== book.record.explainLang) return
    dialog.close()
    if (speech.left) confirmSpeech()
    const since = again?.since ?? 0
    for (const r of picked) {
      const aim = { bookId: book.id, chapterId: r.chapter.id, since }
      const todo = todoIn(r, kinds)
      if (todo.includes('explain')) void startExplain({ ...aim, native: book.record.explainLang, speed: pace }, r.explain)
      if (todo.includes('speech') && r.speech) void startSpeech({ ...aim, voice }, r.speech)
    }
    if (explain.left && flex) setSettings({ prepareSpeed: speed })
    toast(t('started', { count: picked.length }), { label: t('see'), passing: true, run: openJobs })
  }
  const redo = (kind: Kind) => () => {
    setAgain({ kind, since: Date.now() })
    setChosen(new Set(anchor ? [anchor.id] : []))
  }
  const keyless = connected === false
  const some = (kind: Kind) => rows.some((r) => (r[kind]?.left ?? 0) < (r[kind]?.total ?? 0))
  return (
    <Dialog
      testId={ids.prepare.dialog}
      size="form"
      open={open}
      title={t(again ? `again.${again.kind}` : 'title')}
      description={<BookText lang={book.lang}>{book.title}</BookText>}
      onClose={dialog.close}
      actions={
        <Actions>
          {!keyless && (
            <Sum data-testid={ids.prepare.sum} data-id={count} data-explain={explain.left} data-speech={speech.left} aria-live="polite">
              {pending ? (
                t(kinds.includes('explain') && book.explanationState === 'failed' ? 'readFailed' : 'counting')
              ) : picked.length > 0 ? (
                <>
                  <b>{again ? t('again.cost', { money: money(total) }) : money(total)}</b>
                  <span>{[t('sum', { chapters: picked.length, count }), parts && t('cost.parts', parts)].filter(Boolean).join(t('row.and'))}</span>
                  {kinds.length > 1 && explain.left !== speech.left && <span>{t('work', { explanations: explain.left, readings: speech.left })}</span>}
                  <span>{t(again ? 'again.send' : 'send')}</span>
                </>
              ) : kinds.length ? (
                t(rows.some(can) ? 'pick' : 'nothing')
              ) : (
                t('pickKind')
              )}
            </Sum>
          )}
          <Button testId={ids.prepare.cancel} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          {keyless ? (
            <Button testId={ids.prepare.setup} variant="filled" onClick={() => openSettings('keys', dialog.close)}>
              {t('goKey')}
            </Button>
          ) : (
            <Button testId={ids.prepare.start} variant="filled" disabled={pending || !prices || !picked.length} onClick={start}>
              {t(again ? `again.start.${again.kind}` : 'start')}
            </Button>
          )}
        </Actions>
      }
    >
      {keyless && (
        <Notice testId={ids.prepare.notice} title={t('noKey')}>
          {t('noKeyDetail')}
        </Notice>
      )}
      {!again && (
        <Section>
          <CheckRow testId={ids.prepare.kind} id="explain" title={t('kind.explain')} detail={t('explainDetail', { language, model: modelFor('text').name })} checked={want.explain} onChange={(on) => setWant({ ...want, explain: on })} />
          <CheckRow testId={ids.prepare.kind} id="speech" title={t('kind.speech')} detail={t('speechDetail', { voice: voiceLabel(voice) })} checked={want.speech} onChange={(on) => setWant({ ...want, speech: on })} />
        </Section>
      )}
      <Section>
        <header>
          <h3>{t('which')}</h3>
          {rows.length > 1 && (
            <div className="quick">
              {quick.map(({ id, list }) => (
                <ToggleChip key={id} testId={ids.prepare.quick} id={id} label={t(`quick.${id}`)} pressed={list.length === chosen.size && list.every((c) => chosen.has(c.id))} onClick={() => setChosen(new Set(list.map((c) => c.id)))} />
              ))}
            </div>
          )}
          {!again && (some('explain') || some('speech')) && !keyless && (
            <>
              <IconButton testId={ids.prepare.more} icon="more" size="medium" label={t('common:action.more')} onClick={menu.open} />
              <ActionMenu
                control={menu}
                label={t('common:action.more')}
                groups={[[some('explain') && { testId: ids.prepare.againExplain, icon: 'spark', label: t('again.explain'), onSelect: redo('explain') }, some('speech') && { testId: ids.prepare.againSpeech, icon: 'speak', label: t('again.speech'), onSelect: redo('speech') }]]}
              />
            </>
          )}
        </header>
        <Chapters>
          {rows.map((r) => {
            const { chapter } = r
            const job = kinds.map((k) => r.jobs[k]).find(Boolean)
            const ready = chapter.done && kinds.length > 0 && !can(r)
            return (
              <li key={chapter.id}>
                <CheckRow
                  testId={ids.prepare.chapter}
                  id={chapter.id}
                  title={<BookText lang={book.lang}>{book.chapters.length > 1 ? titleOf(chapter) : book.title}</BookText>}
                  detail={says(r)}
                  checked={chosen.has(chapter.id) && can(r)}
                  disabled={!can(r)}
                  mark={ready ? job ? <Ring icon={job.kind === 'speech' ? 'speak' : 'spark'} percent={measuredPercent(job)} idle={job.state !== 'running'} size={28} bad={!!job.error} /> : <Icon name="check" size={24} /> : undefined}
                  onChange={(on) => toggle(chapter.id, on)}
                />
              </li>
            )
          })}
        </Chapters>
      </Section>
      {kinds.includes('explain') && !pending && flex && !keyless && (
        <Section>
          <header>
            <h3>{t('speed.title')}</h3>
          </header>
          <RadioGroup<Settings['prepareSpeed']> label={t('speed.title')} value={speed} onChange={setSpeed}>
            {(['flex', 'fast'] as const).map((s) => (
              <RadioOption key={s} testId={ids.prepare.speed} value={s} title={t(`speed.${s}`)} detail={`${explain.left ? `${money(cost(s))}${t('row.and')}` : ''}${s === 'flex' ? t('speed.flexDetail') : explain.left ? t('speed.fastDetail', { count: minutes }) : t('speed.fastPlain')}`} />
            ))}
          </RadioGroup>
        </Section>
      )}
      <FootNote sx={{ mt: 3 }}>
        {again ? t('again.detail') : t('note')}
        {speech.left > 0 && t('speechLength', { duration: clock(seconds) })}
        {t(isDesktop() ? 'backgroundDesktop' : hasNativeAiQueue() ? 'backgroundAndroid' : 'background')}
      </FootNote>
    </Dialog>
  )
}
