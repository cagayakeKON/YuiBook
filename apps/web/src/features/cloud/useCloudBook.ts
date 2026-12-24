import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import type { Book } from '../../data/index.ts'
import { useCloud } from '../../data/sync/index.ts'
import { awayOf, downloadJob, startDownload } from '../../engine/cloud/index.ts'
import { queue } from '../../engine/queue/index.ts'

export interface CloudBook {
  /** 还在云端；排着、正在下载；自己暂停了；出错停下了 */
  state: 'away' | 'going' | 'paused' | 'bad'
  /** 写在书名下面的一句 */
  text: string
  /** 按钮的名字：点了会怎样 */
  label: string
  done: number
  total: number
  /** 下载、暂停、接着下载 */
  act(): void
}
/** 网络一好会自己接着下。刚变成“正在下载”的这一会儿点下去，本来是想继续，不当成暂停；连点两下也一样 */
const JUST_NOW = 500
/** 这本书的录音还在云端，或者正在下载。都在这台设备上就是 null，什么都不显示 */
export function useCloudBook(book: Book | undefined): CloudBook | null {
  const { t } = useTranslation('shelf')
  const inCloud = useCloud((s) => (book ? s.books.get(book.id) : undefined))
  const job = useStore(queue.jobs, (jobs) => (book ? jobs[downloadJob(book.id)] : undefined))
  const isGoing = job?.state === 'waiting' || job?.state === 'running'
  const since = useRef(0)
  useEffect(() => {
    if (isGoing) since.current = performance.now()
  }, [isGoing])
  if (!book) return null
  const { id, title } = book
  if (job) {
    const { state, done, total } = job
    if (isGoing) return { state: 'going', text: state === 'running' && total > 1 ? t('cloud.going', { done, total }) : t('cloud.waiting'), label: t('cloud.pause'), done, total, act: () => void (performance.now() - since.current > JUST_NOW && queue.pause(job.id)) }
    if (state === 'done') return null
    const failed = !!job.error || state === 'failed'
    return { state: failed ? 'bad' : 'paused', text: t(failed ? 'cloud.stopped' : 'cloud.paused'), label: t(failed ? 'cloud.retry' : 'cloud.resume', { title }), done, total, act: () => queue.resume(job.id) }
  }
  const away = awayOf(book, inCloud)
  return away && { state: 'away', text: t(`cloud.${away.kind}`, { size: away.bytes }), label: t(away.kind === 'audio' ? 'cloud.getAudio' : 'cloud.getSpeech', { title, size: away.bytes }), done: 0, total: away.bytes, act: () => startDownload(id) }
}
