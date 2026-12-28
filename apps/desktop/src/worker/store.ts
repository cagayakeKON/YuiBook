import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeWhole } from '../main/disk.ts'

/** 空间的名字只有空的和 s1、s2……，文件夹不直接用网页给的字 */
export const folderOf = (space: string): string => (space === '' ? 'guest' : /^s[1-9]\d{0,8}$/.test(space) ? space : 'none')
export const keyOf = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 32)
export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** 一件事一个文件夹，清单叫 job.json。读不懂的清单留着不动，也不当作没有 */
export function shelf<T extends { space: string; jobId: string }>(root: string, kind: string) {
  const home = (space: string) => join(root, folderOf(space), kind)
  const at = (space: string, jobId: string) => join(home(space), keyOf(jobId))
  const live = new Map<string, T>()
  const name = (space: string, jobId: string) => `${space}\n${jobId}`
  function load(space: string, jobId: string): T | null {
    const known = live.get(name(space, jobId))
    if (known) return known
    const row = readJson(join(at(space, jobId), 'job.json')) as T | null
    if (row?.space !== space || row.jobId !== jobId) return null
    live.set(name(space, jobId), row)
    return row
  }
  return {
    folder: at,
    load,
    save(row: T): T {
      writeWhole(join(at(row.space, row.jobId), 'job.json'), JSON.stringify(row))
      live.set(name(row.space, row.jobId), row)
      return row
    },
    list(space: string): T[] {
      if (!existsSync(home(space))) return []
      return readdirSync(home(space)).flatMap((folder) => {
        const row = readJson(join(home(space), folder, 'job.json')) as T | null
        return row?.space === space && typeof row.jobId === 'string' && keyOf(row.jobId) === folder ? [load(space, row.jobId) as T] : []
      })
    },
    spaces: (): string[] => (existsSync(root) ? readdirSync(root).flatMap((one) => (one === 'guest' ? [''] : /^s[1-9]\d{0,8}$/.test(one) ? [one] : [])) : []),
    remove(space: string, jobId: string) {
      live.delete(name(space, jobId))
      rmSync(at(space, jobId), { recursive: true, force: true, maxRetries: 3 })
    },
    prepare: (space: string, jobId: string) => mkdirSync(at(space, jobId), { recursive: true }),
  }
}

/** 等一会儿。来了网络、醒过来或者要停下时提前结束 */
export function alarm() {
  const waiting = new Set<() => void>()
  return {
    wait: (ms: number) =>
      new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          waiting.delete(done)
          resolve()
        }
        const timer = setTimeout(done, ms)
        waiting.add(done)
      }),
    ring() {
      for (const done of [...waiting]) done()
    },
  }
}
export const isFull = (error: unknown): boolean => ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException | null)?.code ?? '')
