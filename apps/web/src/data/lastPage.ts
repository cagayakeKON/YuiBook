import { z } from 'zod'
import { nameHere } from './space.ts'

/**
 * 每本书上次眼前的那一页，和那一章里每一份字排在哪里。只是这台设备上的几个数字，不同步：换一台设备，排版就不一样了。
 * 打开书时靠它先只画这一页，不用等前面的都排完。丢了也没关系，只是文字晚一点出来。
 */
const lastPage = z.object({
  /** 排版和这一章的内容指纹。有一样变了就不能用 */
  look: z.string(),
  chapter: z.string(),
  /** 在这一页上开头的句子，从第几句到第几句（含）。眼前的页还没有对上这里的页码时，写成从 0 到 -1，只用 starts */
  first: z.number(),
  last: z.number(),
  page: z.number(),
  pages: z.number(),
  /**
   * 这一页上没有句子开头时，眼前是哪里：很长的一句的第几个字，或者哪一张图。at 是那时记着读到第几句。
   * 换了排版再打开也用得上。同步的进度只记到句子，这个只在这台设备上
   */
  spot: z.object({ at: z.number(), offset: z.number().optional(), block: z.string().optional() }).optional(),
  /** 每一份从哪一栏、多高的地方开始 */
  starts: z.array(z.object({ column: z.number(), top: z.number() })),
})
export type LastPage = z.infer<typeof lastPage>

const KEY = nameHere('yuibook.lastPages')
/** 只留最近读的几本 */
const KEPT = 30
/** 限制单次落盘的估算字符上限，避免占用过多同步存储配额 */
const MAX_CHARS = 240_000
const WRITE_DELAY = 250

let cache: [string, unknown][] | null = null
let cachedRaw: string | null | undefined
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let dirty = false
let hooked = false

const readAll = (): [string, unknown][] => {
  try {
    const raw = localStorage.getItem(KEY)
    if (cache !== null && raw === cachedRaw) return cache
    if (dirty) {
      dirty = false
      clearTimeout(pendingTimer)
      pendingTimer = undefined
    }
    const all: unknown = JSON.parse(raw ?? '[]')
    cache = Array.isArray(all) ? all.filter((x): x is [string, unknown] => Array.isArray(x) && typeof x[0] === 'string') : []
    cachedRaw = raw
    return cache
  } catch {
    cache = null
    cachedRaw = undefined
    return []
  }
}

function writeNow(): void {
  clearTimeout(pendingTimer)
  pendingTimer = undefined
  if (!dirty || !cache) return
  dirty = false
  try {
    let entries = cache.slice(0, KEPT)
    let text = JSON.stringify(entries)
    while (text.length > MAX_CHARS && entries.length > 1) {
      entries = entries.slice(0, entries.length - 1)
      text = JSON.stringify(entries)
    }
    cache = entries
    localStorage.setItem(KEY, text)
    cachedRaw = text
  } catch {
    // 存不下就算了，下次打开时文字晚一点出来
    cachedRaw = undefined
  }
}

function ensureFlushHooks(): void {
  if (hooked || typeof window === 'undefined') return
  hooked = true
  window.addEventListener('pagehide', writeNow)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writeNow()
  })
}

export function flushLastPages(): void {
  writeNow()
}

export function lastPageOf(bookId: string): LastPage | null {
  const found = lastPage.safeParse(readAll().find(([id]) => id === bookId)?.[1])
  return found.success ? found.data : null
}

/** 写入内存缓存并合并落盘，避免每次翻页同步读写和序列化整个 localStorage */
export function keepLastPage(bookId: string, page: LastPage, { immediate = false } = {}): void {
  ensureFlushHooks()
  const entry: [string, unknown] = [bookId, page]
  const next: [string, unknown][] = [entry, ...readAll().filter(([id]) => id !== bookId)].slice(0, KEPT)
  cache = next
  dirty = true
  if (immediate || typeof window === 'undefined') {
    writeNow()
    return
  }
  clearTimeout(pendingTimer)
  pendingTimer = setTimeout(writeNow, WRITE_DELAY)
}
