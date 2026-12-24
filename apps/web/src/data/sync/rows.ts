import { bytesOf, type CloudRow, cloudRow, explainsOf, fingerprint, PUSH_MAX, ROWS_COUNT, type RowsPulled, type RowsPushed, SHELVES, type ShelvesChanged, same, soundsOf } from '@yuibook/shared'
import { type Unsent, unsentId, unsentOf } from '../unsent.ts'
import type { CloudTable } from './cloudTable.ts'
import type { RowKind } from './kinds.ts'
import { ServerTrouble } from './server.ts'

export interface RowsRemote {
  changed(epoch: string | null, after: number): Promise<ShelvesChanged>
  pull(epoch: string, shelf: string, after: number): Promise<RowsPulled>
  push(epoch: string, shelf: string, rows: CloudRow[]): Promise<RowsPushed>
}
type Body = Record<string, unknown>
/** 从服务器来的，放进了本机的哪张表 */
export type RowsEar = (name: RowKind['name'], put: Body[], gone: string[]) => void

/** 一次请求大约这么大 */
const PART = 1_000_000
/** 别的设备一直抢先，最多再合并这么多次，下一轮再说 */
const TURNS = 20
/** 这几格一直跟着。一本书的，打开过那本书才跟 */
const ALWAYS: readonly string[] = [SHELVES.answers, SHELVES.usage, SHELVES.words]
/** 单词朗读和词条的旧钥匙可能包含整段原文。只在传输时缩短，已有缓存仍能命中。 */
const SHORT = '~long/'
const wireKey = async (key: string) => (key.startsWith(SHORT) || !cloudRow.shape.key.safeParse(key).success ? SHORT + (await fingerprint(key)) : key)

/**
 * 解释、问答、朗读的说明、用量：一行一行地同步。
 * 本机改过的在 unsent 里有一行，和内容在同一次写入里，所以不用每次全部比一遍。
 */
export function createRowSync(kinds: readonly RowKind[], table: CloudTable, remote: RowsRemote, tell: RowsEar) {
  const watched = new Set(ALWAYS)
  let seen = 0
  const kindOf = (shelf: string): RowKind => {
    const name = shelf.startsWith('explains/') ? 'explains' : shelf === SHELVES.answers ? 'answers' : shelf === SHELVES.usage ? 'days' : 'sounds'
    return kinds.find((k) => k.name === name) as RowKind
  }
  const idOf = (kind: RowKind, key: string) => unsentId(kind.name, key)

  /** 服务器给的，放进本机。本机也改过的先合并，合出来不一样的还留在 unsent 里，下一步交上去 */
  async function take(shelf: string, given: readonly CloudRow[]): Promise<void> {
    const kind = kindOf(shelf)
    const known = await table.seqs(
      shelf,
      given.map((r) => r.key),
    )
    const rows = given.filter((r, i) => r.seq > (known[i] ?? 0))
    if (!rows.length) return
    const full = new Map<string, string>()
    for (const { key, body } of rows) {
      if (!key.startsWith(SHORT)) continue
      const original = body ? body[kind.id] : await table.fullKey(shelf, key)
      if (!body && original === undefined) continue
      if (typeof original !== 'string' || (await wireKey(original)) !== key) throw new ServerTrouble('broken')
      full.set(key, original)
    }
    const keys = rows.map((r) => kind.toHere(full.get(r.key) ?? r.key))
    const unsent = kind.db.unsent
    const put: Body[] = []
    const gone: string[] = []
    await kind.db.transaction('rw', kind.db.tables, async () => {
      const [mine, marks] = await Promise.all([kind.table.bulkGet(keys), unsent.bulkGet(keys.map((k) => idOf(kind, k)))])
      const sent: string[] = []
      const old: Body[] = []
      rows.forEach(({ body }, i) => {
        const key = keys[i] as string
        const here = mine[i]
        const theirs = body && { ...body, [kind.id]: key }
        // 一边删了、一边改了，留下改过的：都是花钱做的，也可能是用户问的
        const now = marks[i] ? (here && theirs ? kind.merge(here, theirs) : (here ?? theirs)) : theirs
        if (marks[i] && same(now ?? null, theirs)) sent.push(idOf(kind, key))
        if (same(now ?? null, here ?? null)) return
        if (now) put.push(now)
        else gone.push(key)
        if (here) old.push(here)
      })
      await kind.table.bulkPut(put)
      await kind.table.bulkDelete(gone)
      await unsent.bulkDelete(sent)
      await kind.after?.(old)
    })
    await table.setSeqs(shelf, rows, full)
    if (put.length || gone.length) tell(kind.name, put, gone)
  }
  async function pull(shelf: string, epoch: string): Promise<void> {
    for (let more = true; more; ) {
      const { seq } = await table.place(shelf)
      const got = await remote.pull(epoch, shelf, seq)
      await take(shelf, got.rows)
      await table.move(shelf, got.seq)
      more = got.more
    }
  }

  async function push(epoch: string): Promise<void> {
    for (const kind of kinds) {
      for (let turn = 0; ; turn++) {
        const list = await kind.db.unsent.where('table').equals(kind.name).toArray()
        if (!list.length) break
        if (turn === TURNS) throw new ServerTrouble('broken')
        for (const shelf of new Set(list.map((u) => kind.shelfOf(u.key)))) {
          const mine = list.filter((u) => kind.shelfOf(u.key) === shelf)
          for (let i = 0; i < mine.length; ) i += await send(kind, epoch, shelf, mine.slice(i, i + ROWS_COUNT))
        }
      }
    }
  }
  /** 交一次，返回交了几行 */
  async function send(kind: RowKind, epoch: string, shelf: string, list: Unsent[]): Promise<number> {
    const names = list.map((u) => kind.toCloud(u.key))
    const keys = await Promise.all(names.map(wireKey))
    const full = new Map<string, string>()
    const [bodies, seqs, before] = await Promise.all([kind.table.bulkGet(list.map((u) => u.key)), table.seqs(shelf, keys), table.place(shelf)])
    const rows: CloudRow[] = []
    let size = 0
    for (const [i, found] of bodies.entries()) {
      const { [kind.id]: _, ...rest } = found ?? {}
      const key = keys[i] as string
      const name = names[i] as string
      if (name !== key) full.set(key, name)
      const body = found ? (name === key ? rest : { ...rest, [kind.id]: name }) : null
      const mine = bytesOf(JSON.stringify(body))
      if (i && size + mine > PART) break
      size += mine
      rows.push({ key, seq: seqs[i] ?? 0, body })
    }
    // 大得交不上去的，只留在这台设备上
    if (size > PUSH_MAX - 10_000) {
      await clear(kind, list.slice(0, rows.length))
      return rows.length
    }
    const got = await remote.push(epoch, shelf, rows)
    await table.setSeqs(shelf, got.saved, full)
    const saved = new Set(got.saved.map((s) => s.key))
    await clear(
      kind,
      list.filter((_, i) => i < rows.length && saved.has(keys[i] as string)),
    )
    await take(shelf, got.rows)
    // 中间没有别人的修改，就不用把自己刚交的再拉一遍
    if (before.seq >= got.last && got.to > got.from) await table.move(shelf, got.to)
    const all = await table.place('rows')
    if (all.seq === got.from) await moved(got.to, epoch)
    return rows.length
  }
  /** 交好了。交的时候又改过的，记号变了，还要再交 */
  const clear = (kind: RowKind, list: readonly Unsent[]) => {
    const unsent = kind.db.unsent
    return kind.db.transaction('rw', unsent, async () => {
      const now = await unsent.bulkGet(list.map((u) => u.id))
      await unsent.bulkDelete(list.filter((u, i) => now[i]?.mark === u.mark).map((u) => u.id))
    })
  }
  async function moved(seq: number, epoch: string) {
    await table.move('rows', seq, epoch)
    seen = seq
  }
  /** 第一次同步这个账号，或者服务器换过数据库：手上的全部算没有交过 */
  async function all(): Promise<void> {
    for (const kind of kinds) {
      const keys = await kind.table.toCollection().primaryKeys()
      await kind.db.unsent.bulkPut(keys.map((key) => unsentOf(kind.name, key)))
    }
  }

  return {
    async run(withPull = true): Promise<void> {
      for (let again = false; ; again = true) {
        try {
          const now = await table.place('rows')
          seen = now.seq
          let { epoch } = now
          if (!epoch || withPull) {
            const got = await remote.changed(epoch, now.seq)
            if (!epoch) await all()
            epoch = got.epoch
            for (const shelf of got.shelves) if (watched.has(shelf)) await pull(shelf, epoch)
            await moved(got.seq, epoch)
          }
          return await push(epoch)
        } catch (e) {
          if (again || !(e instanceof ServerTrouble) || e.trouble !== 'restart') throw e
          await table.clearRows()
        }
      }
    },
    /** 打开了一本书：拉它的解释和朗读，以后一直跟着 */
    async watch(bookId: string): Promise<void> {
      const { epoch } = await table.place('rows')
      for (const shelf of [explainsOf(bookId), soundsOf(bookId)]) {
        watched.add(shelf)
        // 还没有同步过：第一次同步时会一起拉
        if (epoch) await pull(shelf, epoch)
      }
    },
    /** 确认另一台设备没有在删除期间又做好了一份。 */
    async hasBook(bookId: string): Promise<boolean> {
      for (const kind of kinds) {
        if (kind.name !== 'sounds' && kind.name !== 'explains') continue
        const prefix = kind.name === 'sounds' ? `s/${bookId}/` : `${bookId}/`
        if (await kind.table.where(kind.id).startsWith(prefix).count()) return true
      }
      return false
    },
    /** 所有变化到第几号了 */
    seen: () => seen,
  }
}
export type RowSync = ReturnType<typeof createRowSync>
