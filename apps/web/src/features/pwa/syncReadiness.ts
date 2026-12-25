import type { Records } from '../../data/db/index.ts'

export type RecordsSyncStatus = 'signedOut' | 'expired' | 'offline' | 'working' | 'incomplete' | 'failed' | 'unknown' | 'complete'
export type UploadsSyncStatus = 'signedOut' | 'expired' | 'offline' | 'full' | 'uploading' | 'paused' | 'failed' | 'unknown' | 'complete'

export const RECORDS_SYNC_STATUSES: readonly RecordsSyncStatus[] = ['signedOut', 'expired', 'offline', 'working', 'incomplete', 'failed', 'unknown', 'complete']
export const UPLOADS_SYNC_STATUSES: readonly UploadsSyncStatus[] = ['signedOut', 'expired', 'offline', 'full', 'uploading', 'paused', 'failed', 'unknown', 'complete']

export interface SyncReadinessInput {
  signedIn: boolean
  expired: boolean
  online: boolean
  sync: {
    at: number | null
    working: boolean
    trouble: string | null
    waiting: number
    held: number
  }
  cloud: {
    full: boolean
    bigCount: number
  }
  jobs: readonly { kind: string; state: string; error?: string | null }[]
}

export interface SyncReadiness {
  records: RecordsSyncStatus
  uploads: UploadsSyncStatus
  confirmedComplete: boolean
  needsAttention: boolean
  showCloudAction: boolean
  showJobsAction: boolean
}

/**
 * 分别评估记录同步和书籍/录音文件上传的完成度。
 * 绝不因为已经登录就宣称完成：只有记录和文件都能确认完成时才返回 confirmedComplete = true。
 */
export function assessSyncReadiness(input: SyncReadinessInput): SyncReadiness {
  const { signedIn, expired, online, sync, cloud, jobs } = input
  if (!signedIn) {
    return { records: 'signedOut', uploads: 'signedOut', confirmedComplete: false, needsAttention: false, showCloudAction: false, showJobsAction: false }
  }

  const uploadJobs = jobs.filter((job) => job.kind === 'upload' && job.state !== 'done')
  const importJobs = jobs.filter((job) => job.kind === 'import' && job.state !== 'done')
  const sessionLost = expired || sync.trouble === 'signedOut' || sync.trouble === 'otherAccount'

  if (sessionLost) {
    return {
      records: 'expired',
      uploads: 'expired',
      confirmedComplete: false,
      needsAttention: true,
      showCloudAction: false,
      showJobsAction: uploadJobs.length > 0 || importJobs.length > 0,
    }
  }

  const records: RecordsSyncStatus = !online || sync.trouble === 'offline' ? 'offline' : sync.working ? 'working' : sync.trouble ? 'failed' : sync.waiting > 0 || sync.held > 0 ? 'incomplete' : sync.at === null ? 'unknown' : 'complete'

  const uploads: UploadsSyncStatus =
    cloud.full || uploadJobs.some((job) => job.error === 'cloud.full')
      ? 'full'
      : !online || sync.trouble === 'offline' || uploadJobs.some((job) => job.error === 'offline')
        ? 'offline'
        : uploadJobs.some((job) => job.state === 'failed') || importJobs.some((job) => job.state === 'failed')
          ? 'failed'
          : uploadJobs.some((job) => job.state === 'paused') || importJobs.some((job) => job.state === 'paused')
            ? 'paused'
            : uploadJobs.length > 0 || importJobs.length > 0 || cloud.bigCount > 0 || sync.waiting > 0 || sync.working
              ? 'uploading'
              : sync.trouble
                ? 'failed'
                : sync.at === null
                  ? 'unknown'
                  : 'complete'

  const confirmedComplete = records === 'complete' && uploads === 'complete'
  const needsAttention = !confirmedComplete && records !== 'working' && uploads !== 'uploading'
  return {
    records,
    uploads,
    confirmedComplete,
    needsAttention,
    showCloudAction: uploads === 'full' || uploads === 'failed' || uploads === 'unknown',
    showJobsAction: uploadJobs.length > 0 || importJobs.length > 0,
  }
}

/** 是否有用户自己的书、收藏、笔记、书签或手改（示例不算） */
export function hasPersonalLocalData(records: Pick<Records, 'books' | 'favorites' | 'notes' | 'bookmarks' | 'edits' | 'progress' | 'lookups' | 'timing_edits' | 'tags'>): boolean {
  for (const book of records.books.values()) {
    if (!book.sample && book.removedAt === null) return true
    if (book.updatedAt > 0) return true
  }
  for (const favorite of records.favorites.values()) {
    if (!favorite.sample || favorite.updatedAt > 0) return true
  }
  for (const note of records.notes.values()) if (note.updatedAt > 0) return true
  for (const tag of records.tags.values()) if (tag.updatedAt > 0) return true
  return records.bookmarks.size > 0 || records.edits.size > 0 || records.progress.size > 0 || records.lookups.size > 0 || records.timing_edits.size > 0
}

/** 书架上只有未改动过的示例书（供首次主屏幕启动提示判断） */
export function isOnlySampleShelf(records: Pick<Records, 'books' | 'favorites' | 'notes' | 'bookmarks' | 'edits' | 'progress' | 'lookups' | 'timing_edits' | 'tags'>): boolean {
  let liveSampleBooks = 0
  for (const book of records.books.values()) {
    if (book.removedAt !== null) continue
    if (!book.sample) return false
    liveSampleBooks++
  }
  return liveSampleBooks > 0 && !hasPersonalLocalData(records)
}
