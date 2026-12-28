import type { TFunction } from 'i18next'
import type { Job } from '../data/index.ts'
import { isShared, measuredPercent } from '../engine/queue/index.ts'
import { chaptersOf } from '../engine/text/index.ts'

/** 列表和声音面板使用同一份说明。每个百分比紧跟它所计量的工作。 */
export function describeJob(job: Job, t: TFunction<'jobs'>, language: string) {
  const a = job.activity
  const locale = language
  const number = new Intl.NumberFormat(locale)
  const mb = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const amount = (name: 'lines' | 'segments' | 'chapters' | 'batches' | 'tokens' | 'images' | 'staged' | 'checked' | 'bytes', done: number, total: number) => {
    const format = (v: number) => (name === 'bytes' ? mb.format(v / 1e6) : number.format(v))
    return t(`amount.${name}`, { done: format(done), total: format(total) })
  }
  const percent = measuredPercent(job)
  const details: string[] = []
  const running = job.state === 'running'
  const stopped = job.state === 'paused' || job.state === 'failed'
  const stage = a?.stage ?? 'checking'
  const sending = a?.sending ?? 0
  const waiting = a?.waiting ?? 0
  const parallel = sending && waiting ? t('parallel', { sending, waiting }) : sending ? t('sending', { sending }) : waiting ? t('awaiting', { waiting }) : ''
  let label = t(`stage.${stage}`, { index: a?.index })
  if (job.state === 'waiting') label = t('queued')
  else if (job.state === 'done') label = t('finished')
  else if (job.state === 'failed') label = t('stopped')
  else if (job.state === 'paused') label = t(job.error === 'offline' ? 'stage.network' : isShared(job.error) ? 'waitingForService' : 'paused')
  else if (job.kind === 'align' && stage === 'recognize' && parallel) label = parallel
  if (job.kind === 'align') {
    const alignment = a?.alignment
    if (alignment) {
      const { heard, pieces, written, chapters } = alignment
      if (stage === 'stage' && a?.units) details.push(amount('staged', a.units.done, a.units.total))
      if (stage === 'review' && a?.units) details.push(amount('checked', a.units.done, a.units.total))
      if (stage !== 'stage' || heard > 0) details.push(amount('segments', heard, pieces))
      if (chapters > 0 && (written || heard === pieces)) details.push(amount('chapters', written, chapters))
      if (running && stage === 'recognize' && heard < pieces) details.push(heard ? t('remaining', { left: pieces - heard }) : t('thenMatch'))
      if (running && stage !== 'recognize' && parallel) details.push(parallel)
    }
  } else if (job.kind === 'import') {
    const chapters = chaptersOf(job)
    if (stage === 'pictures' && a?.units) details.push(amount('images', a.units.done, a.units.total))
    if (chapters.total > 0) details.push(amount('tokens', chapters.done, chapters.total))
  } else if (job.kind === 'upload' || job.kind === 'download') {
    if (stage === 'prepareUpload' && a?.units && running) details.push(amount('bytes', a.units.done, a.units.total))
    else if (job.total > 1 && (job.done || stage !== 'checking')) details.push(amount('bytes', job.done, job.total))
  } else if (job.kind === 'explain' && a?.units) details.push(amount('batches', a.units.done, a.units.total))
  else if (job.total > 0) details.push(amount('lines', job.done, job.total))
  if (a?.failed && (running || stopped)) details.push(t('failedCount', { failed: a.failed }))
  if (running && a?.retryAt && a.retryAt > Date.now()) {
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(a.retryAt)
    if (stage === 'retry' || (stage === 'recognize' && !parallel)) label = t('retryTime', { time })
    else details.push(t('retryTime', { time }))
  }
  if (percent !== null && running && details.length) details[0] += ` · ${t('percent', { percent })}`
  return { label, detail: details.join(' · '), percent }
}
