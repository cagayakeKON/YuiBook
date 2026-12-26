import Dexie from 'dexie'
import { nameHere, SPACE } from '../space.ts'

export const HANDOFF_SCHEMA_VERSION = 2
export type NativeHandoffKind = 'download' | 'upload' | 'explain' | 'speech' | 'align'
export type NativeHandoffPhase = 'preparing' | 'submitted' | 'settled'
export type ItemSettlement = 'saved' | 'refused' | 'permanent_failed' | 'retryable_failed' | 'cancelled'

export interface NativeHandoffRow {
  schemaVersion: number
  nativeJobId: string
  businessJobId: string
  kind: NativeHandoffKind
  phase: NativeHandoffPhase
  space: string
  accountId: string
  server: string
  bookId: string
  chapterId?: string
  remotePath?: string
  handle?: string
  mimeType?: string
  totalBytes?: number
  parts?: string[]
  epoch?: string
  seq?: number
  unsentId?: string
  unsentMark?: number
  filePartsDigest?: string
  nativeLang?: string
  model?: string
  voice?: string
  inputDigest: string
  payload?: unknown
  consumedItems: string[]
  itemStates?: Record<string, ItemSettlement>
  updatedAt: number
}

class HandoffDb extends Dexie {
  handoffs!: Dexie.Table<NativeHandoffRow, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ handoffs: 'nativeJobId, businessJobId, kind' })
  }
}

let dbInstance: HandoffDb | null = null
const memoryFallback = new Map<string, NativeHandoffRow>()

function handoffDb(): HandoffDb | null {
  if (typeof indexedDB === 'undefined') return null
  dbInstance ??= new HandoffDb(nameHere('yuibook-native-handoff'))
  return dbInstance
}

/** 仅用于测试验证真实 IndexedDB 关闭重开持久化，不删数据 */
export function closeNativeHandoffDb(): void {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
  }
}

export function isSupportedHandoffRow(raw: unknown): raw is NativeHandoffRow {
  if (!raw || typeof raw !== 'object') return false
  const rec = raw as Partial<NativeHandoffRow>
  return typeof rec.nativeJobId === 'string' && typeof rec.businessJobId === 'string' && typeof rec.kind === 'string' && Array.isArray(rec.consumedItems)
}

export async function saveNativeHandoff<T extends NativeHandoffRow>(rec: T): Promise<void> {
  const db = handoffDb()
  if (!db) {
    memoryFallback.set(rec.nativeJobId, rec)
    return
  }
  await db.handoffs.put(rec)
}

export async function getNativeHandoff<T extends NativeHandoffRow>(nativeJobId: string): Promise<T | undefined> {
  const db = handoffDb()
  const found = db ? await db.handoffs.get(nativeJobId) : memoryFallback.get(nativeJobId)
  if (!isSupportedHandoffRow(found)) return undefined
  return found as T
}

export async function findNativeHandoffByBusinessId<T extends NativeHandoffRow>(businessJobId: string, kind: NativeHandoffKind): Promise<T | undefined> {
  const db = handoffDb()
  const list = db ? await db.handoffs.where('businessJobId').equals(businessJobId).toArray() : [...memoryFallback.values()].filter((r) => r.businessJobId === businessJobId)
  const found = list.find((r) => isSupportedHandoffRow(r) && r.kind === kind && r.space === SPACE)
  return found as T | undefined
}

export async function deleteNativeHandoff(nativeJobId: string): Promise<void> {
  const db = handoffDb()
  if (!db) {
    memoryFallback.delete(nativeJobId)
    return
  }
  await db.handoffs.delete(nativeJobId)
}
