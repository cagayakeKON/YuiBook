import { explainsOf, preserveStudy, SHELVES, soundsOf } from '@yuibook/shared'
import type Dexie from 'dexie'
import type { Table } from 'dexie'
import type { Files } from '../content/files.ts'
import type { AnswerRow, ExplainRow } from '../explains/row.ts'
import type { SoundRow } from '../sounds/row.ts'
import { type Unsent, unsentOf } from '../unsent.ts'
import type { Usage, UsageRow } from '../usage/index.ts'

type Body = Record<string, unknown>
/** 一种一行一行同步的东西：存在哪张表、放在云端的哪一格、两边都改了怎么合 */
export interface RowKind {
  name: 'explains' | 'sounds' | 'answers' | 'days'
  db: Dexie & { unsent: Table<Unsent, string> }
  table: Table<Body, string>
  /** 主键在云端单独写，不放在内容里 */
  id: 'key' | 'id'
  shelfOf(key: string): string
  /** 云端的钥匙和本机的钥匙互相换 */
  toCloud(key: string): string
  toHere(key: string): string
  /** 两边都有、又不一样 */
  merge(mine: Body, theirs: Body): Body
  /** 换掉了的旧的一行，还要收拾什么。在同一次写入里做 */
  after?(old: Body[]): Promise<void>
}
const text = (value: unknown): string => JSON.stringify(value)
/** 时间一样时也要有先后，不然两台设备各选各的，永远合不拢 */
const newer = <R extends { madeAt: number }>(a: R, b: R): R => (a.madeAt !== b.madeAt ? (a.madeAt > b.madeAt ? a : b) : text(a) > text(b) ? a : b)

export function mergeSounds(a: SoundRow, b: SoundRow): SoundRow {
  // 同一个声音只是换了文件（几句接成了一个）时，做好的时间一样，用名字大的，也就是后接的
  const now = a.madeAt !== b.madeAt ? newer(a, b) : a.file > b.file ? a : b
  return { ...now, uses: Math.max(a.uses, b.uses) }
}
/** 查询的结果用新的，接着问过的两边都留 */
export function mergeAnswers(mine: AnswerRow, theirs: AnswerRow): AnswerRow {
  const now = newer(mine, theirs)
  const seen = new Set(theirs.talks.map(text))
  return { ...now, result: now.result ? preserveStudy(now.result, now === mine ? theirs.result : mine.result) : (mine.result ?? theirs.result), talks: [...theirs.talks, ...mine.talks.filter((t) => !seen.has(text(t)))], cost: Math.max(mine.cost, theirs.cost) }
}

/** 别的设备的用量，在本机的编号前面有这个 */
const OTHER = '@'
export function rowKinds(files: Files, usage: Usage, device: string): RowKind[] {
  const same = (key: string) => key
  const plain = { id: 'key', toCloud: same, toHere: same, db: files } as const
  const kind = <R>(table: Table<R, string>, how: Omit<RowKind, 'table' | 'merge'> & { merge(mine: R, theirs: R): R }) => ({ ...how, table }) as unknown as RowKind
  return [
    kind<ExplainRow>(files.explains, { ...plain, name: 'explains', shelfOf: (key) => explainsOf(key.slice(0, key.indexOf('/'))), merge: newer }),
    kind<SoundRow>(files.sounds, {
      ...plain,
      name: 'sounds',
      shelfOf: (key) => (key.startsWith('s/') ? soundsOf(key.split('/')[1] ?? '') : SHELVES.words),
      merge: mergeSounds,
      async after(old) {
        // 没有哪一行再用的声音文件，本机和云端都不留
        for (const file of new Set(old.map((r) => String(r.file)).filter(Boolean))) {
          if (await files.sounds.where('file').equals(file).count()) continue
          await files.files.delete(file)
          await files.unsent.put(unsentOf('files', file))
        }
      },
    }),
    kind<AnswerRow>(files.answers, { ...plain, name: 'answers', shelfOf: () => SHELVES.answers, merge: mergeAnswers }),
    kind<UsageRow>(usage.days, {
      name: 'days',
      id: 'id',
      db: usage,
      shelfOf: () => SHELVES.usage,
      toCloud: (key) => (key.startsWith(OTHER) ? key.slice(1) : `${device}|${key}`),
      toHere: (key) => (key.startsWith(`${device}|`) ? key.slice(device.length + 1) : `${OTHER}${key}`),
      // 自己花的只有自己记
      merge: (mine, theirs) => (mine.id.startsWith(OTHER) ? theirs : mine),
    }),
  ]
}
