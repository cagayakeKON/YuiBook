import { bookOf, type CloudFile, FILES_COUNT, type FileSave, type FileSaved, type FilesDropped, type FilesPulled, PART, partHashOf, same } from '@yuibook/shared'
import { asBlob, type Files, type StoredFile, saveBlob } from '../content/files.ts'
import { type Unsent, unsentId, unsentOf } from '../unsent.ts'
import type { CloudTable, Held } from './cloudTable.ts'
import { ServerTrouble, troubleOf, withRestart } from './server.ts'

export interface FilesRemote {
  pull(epoch: string | null, after: number): Promise<FilesPulled>
  save(file: FileSave): Promise<FileSaved>
  drop(epoch: string, files: { path: string; seq: number }[]): Promise<FilesDropped>
  /** zip 是值得压一下再传的 */
  putPart(hash: string, bytes: Uint8Array<ArrayBuffer>, zip: boolean): Promise<unknown>
  getPart(hash: string): Promise<Uint8Array<ArrayBuffer>>
}
export interface FilesPorts {
  /** 这本书还在书架上。移除了的不再传 */
  isLive(bookId: string): boolean
  /** 现在的记录正用着它：别处删了，这里也不跟着删，再传一遍 */
  isUsed(path: string): boolean
  /** 两台设备各有一份、内容不同，留本机的吗 */
  keepsMine(path: string, mine: unknown, theirs: () => Promise<unknown>): Promise<boolean>
  /** 拿到了、换掉了、删掉了这几个 */
  onArrive(paths: readonly string[]): void
  /** 这几个有变化，包括手上有没有。空的是要排队传的变了 */
  onChange(list: readonly Held[]): void
}
/** 一件要传很久的事。一份一份做，每一份做完都存好了 */
export interface Transfer {
  step(): Promise<{ done: number; total: number } | null>
  close(): void
}

const AT_ONCE = 4
const JSON_TYPE = 'application/json'
const AUDIO: Record<string, string> = { m4a: 'audio/mp4', m4b: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac' }

/** 先传哪些。目录要等正文和插图都传好，别的设备看到目录就能读 */
const ORDER = ['text', 'find', 'assets', 'timing', 'outline.json', 'lyrics', 'heard', 'asked', 'speech', 'source', 'audio']
export const orderOf = (path: string): number => {
  const [top, , folder = ''] = path.split('/')
  return top === 'books' ? ORDER.indexOf(folder) : 0
}
/** 读书用得到的，都很小。打开一本书以后在后面慢慢拿齐 */
export const isForReading = (path: string): boolean => bookOf(path) !== null && orderOf(path) <= ORDER.indexOf('outline.json')
/** 原书留在云端就行，读的时候用不到 */
const isSource = (path: string): boolean => path.split('/')[2] === 'source'

/** 录音要写清楚是什么格式，边下边听时播放器才认得。没有写的按里面开头几个字节认 */
async function typeOf(path: string, blob: Blob, name: string | undefined): Promise<string> {
  if (path.split('/')[2] !== 'audio' || blob.type.startsWith('audio/')) return blob.type
  const byName = AUDIO[name?.split('.').at(-1)?.toLowerCase() ?? '']
  if (byName) return byName
  const head = new TextDecoder('latin1').decode(await blob.slice(0, 12).arrayBuffer())
  return head.slice(4, 8) === 'ftyp' ? 'audio/mp4' : head.startsWith('RIFF') ? 'audio/wav' : head.startsWith('OggS') ? 'audio/ogg' : head.startsWith('fLaC') ? 'audio/flac' : 'audio/mpeg'
}

/** 书的文件和声音：先传小的，大的一段一段传，断了接着没有的那一段 */
export function createFileSync(db: Files, table: CloudTable, remote: FilesRemote, { isLive, isUsed, keepsMine, onArrive, onChange }: FilesPorts, nameOf: (path: string) => string | undefined = () => undefined) {
  let entries = new Map<string, Held>()
  let epoch: string | null = null
  let seq = 0
  /** 正在取的，同一个不取两次 */
  const coming = new Map<string, Promise<number | null>>()
  /** 太大、要排队传的：书 → 文件 → 多大 */
  const big = new Map<string, Map<string, number>>()

  /** 上次拿新的拿到一半就关掉了的，这次打开时再拿 */
  let mended = false
  /** 服务器从备份恢复过，可能少了文件：一样的也要再问一次，好把缺的补上 */
  let doubted = false

  const set = async (list: readonly Held[]) => {
    if (!list.length) return
    await table.putFiles(list)
    for (const e of list) entries.set(e.path, e)
    onChange(list)
  }
  let opened = false
  let opening: Promise<void> | null = null
  async function readIndex() {
    const place = await table.place('files')
    if (opened && place.seq === seq && place.epoch === epoch && epoch) return
    entries = new Map((await table.files()).map((f) => [f.path, f]))
    ;({ seq, epoch } = place)
    opened = true
    onChange([])
  }
  function open() {
    opening ??= readIndex().finally(() => {
      opening = null
    })
    return opening
  }
  /** 启动预读失败不等于清单为空。按需读取前可以再试，并发请求共用一次。 */
  const ready = () => opening ?? (opened ? Promise.resolve() : open())
  const move = async (to: number, known: string) => {
    await table.move('files', to, known)
    ;[seq, epoch] = [to, known]
  }
  const stage = (paths: readonly string[]) => db.unsent.bulkPut(paths.map((path) => unsentOf('files', path)))
  const waiting = async () => ((await db.unsent.where('table').equals('files').toArray()) as Unsent[]).sort((a, b) => orderOf(a.key) - orderOf(b.key))
  const clear = (u: Unsent) =>
    db.transaction('rw', db.unsent, async () => {
      if ((await db.unsent.get(u.id))?.mark === u.mark) await db.unsent.delete(u.id)
    })

  /** 清单里有变化的。手上的旧了就换掉，别处删了的也删掉 */
  async function take(files: readonly CloudFile[]): Promise<void> {
    const news = files.filter((f) => f.seq > (entries.get(f.path)?.seq ?? 0))
    if (!news.length) return
    const paths = news.map((f) => f.path)
    const [here, marks] = await Promise.all([db.files.where('path').anyOf(paths).primaryKeys(), db.unsent.bulkGet(paths.map((p) => unsentId('files', p)))])
    const pendingHere = await table.conflicts.bulkGet(paths.map((p) => unsentId('files', p)))
    const have = new Set(here)
    const gone: string[] = []
    const stale: string[] = []
    // 在替换清单前处理删除标记，不能把后拉到的版本号借给离线删除。
    const protectedPaths = new Set<string>()
    for (const [i, f] of news.entries()) {
      const old = entries.get(f.path)
      const mark = marks[i]
      const id = unsentId('files', f.path)
      const pending = pendingHere[i]
      if (old?.restoring || pending) {
        const base = old?.baseline
        if (!pending && old?.restoring && (same(base, f.file) || same(old.previous, f.file))) {
          if (mark) protectedPaths.add(f.path)
          continue
        }
        if (mark || pending || base === null) {
          const local = await read(f.path)
          if (!local ? !f.file : !!f.file && isSame(f.file, local, await partsOf(local.blob))) {
            if (pending) await table.conflicts.delete(id)
            if (mark) protectedPaths.add(f.path)
          } else {
            const theirs = f.file ? await decode(f.path, f.file.type, await whole(f.file.parts)) : null
            await table.conflicts.put({ kind: 'files', key: f.path, id, seq: f.seq, mine: local?.row ?? null, theirs, mark: mark?.mark })
            protectedPaths.add(f.path)
          }
        }
      } else if (mark && !have.has(f.path)) {
        await clear(mark)
      }
    }
    const next = news.map((f, i): Held => {
      if (protectedPaths.has(f.path)) return { ...f, mine: f.seq }
      if (!have.has(f.path)) return { ...f, mine: 0 }
      if (marks[i]) return { ...f, mine: -1 }
      if (f.file) stale.push(f.path)
      else gone.push(f.path)
      return { ...f, mine: f.file ? -1 : 0 }
    })
    const kept = gone.filter(isUsed)
    await stage(kept)
    await db.files.bulkDelete(gone.filter((p) => !kept.includes(p)))
    await set(next)
    if (gone.length > kept.length) onArrive(gone.filter((p) => !kept.includes(p)))
    // 以前就有这一份、没有写着要交的：别的设备换过了，拿新的
    for (const path of stale) await restore(path)
  }
  async function mend(): Promise<void> {
    if (mended) return
    const unsure = [...entries.values()].filter((e) => e.mine === -1 && e.file).map((e) => e.path)
    const marks = await db.unsent.bulkGet(unsure.map((p) => unsentId('files', p)))
    for (const [i, path] of unsure.entries()) if (!marks[i]) await restore(path)
    mended = true
  }
  /** 清单上有、服务器却没有这一段。等那台设备再传一遍 */
  async function restore(path: string): Promise<void> {
    try {
      await bring(path)
    } catch (error) {
      if (troubleOf(error) !== 'notFound') throw error
    }
  }
  async function pull(): Promise<void> {
    for (let more = true; more; ) {
      const got = await remote.pull(epoch, seq)
      // 第一次同步这个账号：手上的全部算没有交过，再和云端的一个个对
      if (!epoch) {
        const paths = await db.files.toCollection().primaryKeys()
        await stage([...paths, ...[...entries.values()].filter((f) => f.restoring && f.baseline === null && !paths.includes(f.path)).map((f) => f.path)])
      }
      await take(got.files)
      await move(got.seq, got.epoch)
      more = got.more
    }
    // 旧库里曾列过、本机没下载、恢复库也没有的文件，不再当作云端可下载的内容。
    const absent = [...entries.values()].filter((e) => e.restoring && e.seq === 0 && e.file && e.mine === 0).map((e) => e.path)
    if (absent.length) {
      await table.removeFiles(absent)
      for (const path of absent) entries.delete(path)
      onChange([])
    }
  }

  interface Found {
    blob: Blob
    type: string
    row: StoredFile
  }
  async function read(path: string): Promise<Found | null> {
    const row = await db.files.get(path)
    if (!row) return null
    const blob = asBlob(row)
    return { row, ...(blob ? { blob, type: await typeOf(path, blob, nameOf(path)) } : { blob: new Blob([JSON.stringify(row.data)]), type: JSON_TYPE }) }
  }
  const pieceOf = async (blob: Blob, n: number) => new Uint8Array(await blob.slice(n * PART, (n + 1) * PART).arrayBuffer())
  async function partsOf(blob: Blob): Promise<string[]> {
    const parts: string[] = []
    for (let n = 0; n * PART < blob.size; n++) parts.push(await partHashOf(await pieceOf(blob, n)))
    return parts
  }

  /** 两边各有一份、内容不同。留云端的就拿来换掉手上的，返回 true */
  async function yields(u: Unsent, row: StoredFile, theirs: CloudFile): Promise<boolean> {
    const { file } = theirs
    await set([{ ...theirs, mine: file ? -1 : 0 }])
    // 别处删了、这里还要的，再交一次就好
    if (!file || (await keepsMine(u.key, row.data, async () => (await decode(u.key, file.type, await whole(file.parts))).data))) return false
    await clear(u)
    await bring(u.key)
    return true
  }
  /** 交一个文件。返回还差哪几段；null 是这个文件的事做完了 */
  async function offer(u: Unsent, found: Found, parts: string[]): Promise<number[] | null> {
    const { blob, type, row } = found
    const path = u.key
    const file = { size: blob.size, type, parts }
    const got = await remote.save({ epoch: epoch ?? '', path, seq: entries.get(path)?.seq ?? 0, ...file })
    if (got.state === 'missing') return got.parts.map((hash) => parts.indexOf(hash))
    if (got.state === 'saved') {
      const prior = entries.get(path)
      await set([{ path, seq: got.seq, file, mine: got.seq, previous: same(prior?.file, file) ? prior?.previous : prior?.file }])
      if (seq === got.from) await move(got.seq, epoch ?? '')
      await clear(u)
      return null
    }
    return (await yields(u, row, got.file)) ? null : offer(u, found, parts)
  }
  async function getPart(hash: string) {
    const bytes = await remote.getPart(hash)
    if ((await partHashOf(bytes)) !== hash) throw new ServerTrouble('broken')
    return bytes
  }
  const whole = async (parts: readonly string[]): Promise<Blob> => {
    const pieces: Uint8Array<ArrayBuffer>[] = []
    for (const hash of parts) pieces.push(await getPart(hash))
    return new Blob(pieces)
  }
  const isText = (type: string) => type === JSON_TYPE || type.startsWith('text/')
  /** 云端已经有一样的，或者用云端的那一份：不用传了 */
  async function settled(u: Unsent, found: Found, parts: string[]): Promise<boolean> {
    const known = entries.get(u.key)
    if (known?.restoring && known.seq === 0) return false
    if (!known?.file || known.mine === known.seq) return !doubted && !!known?.file && isSame(known.file, found, parts) && (await keep(u, known))
    if (!isSame(known.file, found, parts)) return yields(u, found.row, known)
    return !doubted && keep(u, known)
  }
  const isSame = (file: Held['file'], { blob, type }: Found, parts: string[]) => same(file, { size: blob.size, type, parts })
  async function keep(u: Unsent, known: Held): Promise<true> {
    await set([{ ...known, mine: known.seq }])
    await clear(u)
    return true
  }
  async function send(u: Unsent, found: Found): Promise<void> {
    const parts = await partsOf(found.blob)
    // 云端的那一份不是从这里传的，也没有拿来过，要先比
    if (await settled(u, found, parts)) return
    for (let turn = 0; turn < 3; turn++) {
      const left = await offer(u, found, parts)
      if (!left) return
      for (const n of left) await remote.putPart(parts[n] as string, await pieceOf(found.blob, n), isText(found.type))
    }
    throw new ServerTrouble('broken')
  }

  async function decode(path: string, type: string, blob: Blob): Promise<StoredFile> {
    if (type === JSON_TYPE) return { path, data: JSON.parse(await blob.text()) }
    // 小的存成一整块数据，哪里都能存；大的存成 Blob，不用整个读进内存
    if (blob.size <= PART) return { path, data: await blob.arrayBuffer(), type }
    return { path, data: new Blob([blob], { type }) }
  }
  /** 保存时再看一次。网络请求期间，清单、本机修改和删除都可能变了。 */
  async function store(e: Held, file: StoredFile) {
    const { path } = e
    const save = (row: StoredFile) =>
      db.transaction('rw', db.files, db.unsent, db.pieces, async () => {
        if ((await db.unsent.get(unsentId('files', path))) || entries.get(path) !== e) return false
        await db.files.put(row)
        await db.pieces.where('path').equals(path).delete()
        return true
      })
    const saved = file.data instanceof Blob ? await saveBlob(file.data, (data, type) => save({ path, data, type })) : await save(file)
    if (!saved || entries.get(path) !== e) return
    await set([{ ...e, mine: e.seq }])
    onArrive([path])
  }
  /** 按需取和后台下载共用一步。返回本版已存的字节数，null 表示不用再取。 */
  function fetchStep(path: string): Promise<number | null> {
    const known = coming.get(path)
    if (known) return known
    const work = receive(path).finally(() => coming.delete(path))
    coming.set(path, work)
    return work
  }
  async function receive(path: string): Promise<number | null> {
    const e = entries.get(path)
    if (!e?.file || e.mine === e.seq) return null
    if (await db.unsent.get(unsentId('files', path))) {
      // 刚在这里写过或删除的，交的时候再比
      if (e.mine === 0 && entries.get(path) === e) await set([{ ...e, mine: -1 }])
      return null
    }
    const { file } = e
    const current = () => entries.get(path) === e
    let blob: Blob
    if (file.size <= PART) blob = await whole(file.parts)
    else {
      // 只认这条路径、这个位置、这个指纹的段。中断或换版后仍可复用完全相同的段。
      const ids = file.parts.map((hash, n) => `${path}#${n}#${hash}`)
      const ready = new Set(await db.pieces.where('path').equals(path).primaryKeys())
      const missing = ids.flatMap((id, n) => (ready.has(id) ? [] : [n]))
      const some = missing.slice(0, 2)
      await Promise.all(
        some.map(async (n) => {
          const bytes = await getPart(file.parts[n] as string)
          if (!current()) return
          const piece = { id: ids[n] as string, path, n }
          await saveBlob(new Blob([bytes]), (data) => db.pieces.put({ ...piece, data }), bytes.buffer)
        }),
      )
      if (!current()) return 0
      if (missing.length > some.length) return Math.min(file.size, (ids.length - missing.length + some.length) * PART)
      const pieces = await db.pieces.bulkGet(ids)
      const chunks: BlobPart[] = []
      for (const [n, p] of pieces.entries()) {
        if (!p) return 0
        if (p.n !== n || p.path !== path || (p.data instanceof Blob ? p.data.size : p.data.byteLength) !== Math.min(PART, file.size - n * PART)) {
          await db.pieces.delete(p.id)
          throw new ServerTrouble('broken')
        }
        chunks.push(p.data)
      }
      blob = new Blob(chunks)
    }
    if (!current()) return 0
    if (blob.size !== file.size) throw new ServerTrouble('broken')
    await store(e, await decode(path, file.type, blob))
    return entries.get(path)?.mine === e.seq ? null : 0
  }
  async function bring(path: string): Promise<void> {
    while ((await fetchStep(path)) !== null) {
      // 用到的文件一直取到当前版本完整
    }
  }
  const isAway = (e: Held | undefined): e is Held & { file: NonNullable<Held['file']> } => !!e?.file && e.mine === 0
  async function several<T>(list: readonly T[], work: (it: T) => Promise<void>): Promise<void> {
    const left = [...list]
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let it = left.shift(); it !== undefined; it = left.shift()) await work(it)
      }),
    )
  }

  /** 现在能交的小文件全部交上去。大的记下来，由后台任务传 */
  async function pushSmall(only?: (path: string) => boolean): Promise<void> {
    const conflicts = new Set(await table.conflicts.toCollection().primaryKeys())
    const list = (await waiting()).filter((u) => !conflicts.has(u.id) && (!only || only(u.key)))
    const live = list.filter(({ key }) => isLive(bookOf(key) ?? '') || bookOf(key) === null)
    const gone: Unsent[] = []
    const seenBig = new Map<string, Map<string, number>>()
    /** 目录要等同一本书的正文、插图都交好 */
    const unread = new Map<string, number>()
    for (const { key } of live) if (isForReading(key) && !key.endsWith('/outline.json')) unread.set(bookOf(key) ?? '', (unread.get(bookOf(key) ?? '') ?? 0) + 1)
    const one = async (u: Unsent) => {
      const book = bookOf(u.key)
      const found = await read(u.key)
      if (!found) return void gone.push(u)
      if (u.key.endsWith('/outline.json') && ((found.row.data as { pictures?: boolean })?.pictures !== true || unread.get(book ?? ''))) return
      if (book && found.blob.size > PART) {
        seenBig.set(book, (seenBig.get(book) ?? new Map()).set(u.key, found.blob.size))
        return
      }
      await send(u, found)
      if (book && isForReading(u.key)) unread.set(book, (unread.get(book) ?? 1) - 1)
    }
    const outline = (u: Unsent) => u.key.endsWith('/outline.json')
    const cut = live.findIndex(outline)
    // 目录前面的先全部做完
    const [first, then] = cut < 0 ? [live, []] : [live.slice(0, cut), live.slice(cut)]
    await several(first, one)
    await several(then, one)
    // 移除了的书也可能删了东西
    for (const u of list) if (!live.includes(u) && !(await db.files.where('path').equals(u.key).count())) gone.push(u)
    await dropped(gone)
    if (only) return
    const unchanged = big.size === seenBig.size && [...seenBig].every(([id, m]) => [...m].every(([p, n]) => big.get(id)?.get(p) === n) && m.size === big.get(id)?.size)
    if (unchanged) return
    big.clear()
    for (const [id, m] of seenBig) big.set(id, m)
    onChange([])
  }
  async function dropped(list: readonly Unsent[]): Promise<void> {
    const there = list.filter((u) => {
      const known = entries.get(u.key)
      return (known?.restoring && known.seq === 0) || (!!known?.file && known.mine === known.seq)
    })
    for (const u of list) if (!there.includes(u)) await clear(u)
    for (let i = 0; i < there.length; i += FILES_COUNT) {
      const some = there.slice(i, i + FILES_COUNT)
      const got = await remote.drop(
        epoch ?? '',
        some.map((u) => ({ path: u.key, seq: entries.get(u.key)?.seq ?? 0 })),
      )
      await set(got.dropped.map((d) => ({ ...d, file: null, mine: 0, previous: entries.get(d.path)?.file })))
      if (seq === got.from) await move(got.to, epoch ?? '')
      // 别的设备后来又换过的，留着它的
      for (const u of some) if (!got.inUse?.includes(u.key)) await clear(u)
    }
  }

  /** 文件段上传时可以删除，交清单和彻底删除必须排好先后。几个标签页用同一把锁。 */
  const writes = new Map<string, Promise<unknown>>()
  const manifest = <T>(bookId: string, work: () => Promise<T>): Promise<T> => {
    if (globalThis.navigator?.locks) return navigator.locks.request(`${db.name}.manifest.${bookId}`, work) as Promise<T>
    const previous = writes.get(bookId) ?? Promise.resolve()
    const next = previous.then(work, work).finally(() => {
      if (writes.get(bookId) === next) writes.delete(bookId)
    })
    writes.set(bookId, next)
    return next
  }
  /** 大文件一段一段传。换成接着做时，服务器说还缺哪几段就只传那几段 */
  function upload(bookId: string): Transfer {
    type Sending = { u: Unsent; found: Found; parts: string[]; left: number[] }
    let now: Sending | null = null
    const current = async ({ u }: Sending) => isLive(bookId) && !(await table.conflicts.get(u.id)) && (await db.unsent.get(u.id))?.mark === u.mark
    const submit = (item: Sending) =>
      manifest(bookId, async () => {
        if (!(await current(item))) return false
        const { u, found, parts } = item
        const missing = (await settled(u, found, parts)) ? null : await offer(u, found, parts)
        item.left = missing ?? []
        // 提交时本机又换过一版，保留待传路径，下一步重新读取。
        return !!missing || !(await db.unsent.get(u.id))
      })
    let done = 0
    const total = () => done + (now ? now.found.blob.size : 0) + [...(big.get(bookId) ?? [])].filter(([p]) => p !== now?.u.key).reduce((sum, [, n]) => sum + n, 0)
    return {
      async step() {
        if (now && !(await current(now))) now = null
        if (!now) {
          const [path] = [...(big.get(bookId)?.keys() ?? [])].sort((a, b) => orderOf(a) - orderOf(b))
          const u = path && isLive(bookId) && (await db.unsent.get(unsentId('files', path)))
          const found = u && !(await table.conflicts.get(u.id)) && (await read(path))
          if (!path || !u || !found) {
            if (path) big.get(bookId)?.delete(path)
            if (path && isLive(bookId)) return { done, total: Math.max(1, total()) }
            onChange([])
            return null
          }
          now = { u, found, parts: await partsOf(found.blob), left: [] }
        } else if (now.left.length) {
          const { found, parts } = now
          const some = now.left.slice(0, 2)
          await Promise.all(some.map(async (n) => remote.putPart(parts[n] as string, await pieceOf(found.blob, n), false)))
          now.left = now.left.slice(some.length)
        }
        // 没有待传段时先交清单。提交失败时 left 仍为空，原任务重试会回到这里。
        if (!now.left.length && !(await submit(now))) {
          now = null
          return { done, total: Math.max(1, total()) }
        }
        const sent = now.found.blob.size - now.left.reduce((sum, n) => sum + Math.min(PART, (now?.found.blob.size ?? 0) - n * PART), 0)
        if (now.left.length) return { done: done + sent, total: total() }
        big.get(bookId)?.delete(now.u.key)
        done += now.found.blob.size
        now = null
        return { done, total: total() }
      },
      close: () => undefined,
    }
  }
  /** 这本书还有哪些不在本机。原书不用 */
  const awayIn = (bookId: string) => [...entries.values()].filter((e) => isAway(e) && bookOf(e.path) === bookId && !isSource(e.path)) as (Held & { file: NonNullable<Held['file']> })[]
  /** 下载一本书：先拿小的，再一段一段拿录音。拿到的每一段都先存着 */
  function download(bookId: string): Transfer {
    let got = 0
    return {
      async step() {
        const left = awayIn(bookId).sort((a, b) => orderOf(a.path) - orderOf(b.path) || a.file.size - b.file.size)
        const total = got + left.reduce((sum, e) => sum + e.file.size, 0)
        const small = left.filter((e) => e.file.size <= PART).slice(0, AT_ONCE * 2)
        if (small.length) {
          await several(small, (e) => bring(e.path))
          got += small.reduce((sum, e) => sum + e.file.size, 0)
          return { done: got, total }
        }
        const [e] = left
        if (!e) return null
        const progress = await fetchStep(e.path)
        if (progress !== null) return { done: got + progress, total }
        got += e.file.size
        return { done: got, total }
      },
      close: () => undefined,
    }
  }

  return {
    open,
    ready,
    run(withPull = true): Promise<void> {
      return withRestart(
        async () => {
          await open()
          if (withPull || !epoch) await pull()
          for (const c of await table.conflicts.where('kind').equals('files').toArray()) {
            const mark = (await db.unsent.get(c.id))?.mark
            if (c.mark !== mark) await table.conflicts.update(c.id, { mark, mine: (await db.files.get(c.key)) ?? null })
          }
          await mend()
        },
        async () => {
          await table.clearFiles()
          entries.clear()
          opened = false
          doubted = true
          ;[seq, epoch] = [0, null]
        },
      )
    },
    pushSmall,
    async choose(id: string, seq: number, local: boolean, expected?: { mark?: number }) {
      const c = await table.conflicts.get(id)
      if (c?.kind !== 'files' || (expected && expected.mark !== c.mark) || c.seq !== seq || entries.get(c.key)?.seq !== seq) throw new ServerTrouble('restart')
      const value = (local ? c.mine : c.theirs) as StoredFile | null
      await db.transaction('rw', db.files, db.unsent, db.pieces, async () => {
        const current = await db.unsent.get(id)
        if (current?.mark !== c.mark) throw new ServerTrouble('restart')
        if (value) await db.files.put(value)
        else await db.files.delete(c.key)
        await db.pieces.where('path').equals(c.key).delete()
        await db.unsent.put(unsentOf('files', c.key))
      })
      await table.conflicts.delete(id)
      onArrive([c.key])
    },
    async waiting(): Promise<number> {
      const list = await waiting()
      const kept = list.filter(({ key }) => {
        const id = bookOf(key)
        return id !== null && !isLive(id)
      })
      // 已移除的书不传本机副本，但彻底删除仍要等服务器确认。
      const copies = kept.length
        ? await db.files
            .where('path')
            .anyOf(kept.map((u) => u.key))
            .count()
        : 0
      return list.length - copies
    },
    /** 这几个手上没有的，从云端拿来 */
    async need(paths: readonly string[]): Promise<void> {
      await ready()
      await several(
        paths.filter((p) => isAway(entries.get(p))),
        bring,
      )
    },
    /** 以这几个字开头、手上没有的 */
    under: (prefix: string): string[] => [...entries.values()].filter((e) => e.path.startsWith(prefix) && isAway(e)).map((e) => e.path),
    find: (path: string): Held | undefined => entries.get(path),
    /** 本机录音打不开时，只允许回退到已经同步完成的同一份录音。 */
    async canStreamCopy(path: string, size: number) {
      const e = entries.get(path)
      if (!e?.file || e.seq <= 0 || e.mine !== e.seq || e.restoring || e.file.size !== size) return false
      const id = unsentId('files', path)
      return !(await db.unsent.get(id)) && !(await table.conflicts.get(id)) && entries.get(path) === e
    },
    all: (): Iterable<Held> => entries.values(),
    big: (): ReadonlyMap<string, ReadonlyMap<string, number>> => big,
    upload,
    download,
    /** 为 Android 原生后台传输提供待下载大文件清单（仅读取元数据，不改变 Web 执行路径） */
    nextBigDownload(bookId: string): { path: string; seq: number; epoch: string; size: number; remaining: number; type: string; parts: string[] } | null {
      const left = awayIn(bookId)
      const target = left.filter((e) => e.file.size > PART).sort((a, b) => orderOf(a.path) - orderOf(b.path) || a.file.size - b.file.size)[0]
      if (!target) return null
      const remaining = left.reduce((sum, e) => sum + e.file.size, 0)
      return { path: target.path, seq: target.seq, epoch: epoch ?? '', size: target.file.size, remaining, type: target.file.type, parts: [...target.file.parts] }
    },
    /** 为 Android 原生后台传输提供待上传大文件清单、原始 unsent 标记与分片摘要 */
    async nextBigUpload(bookId: string): Promise<{ path: string; seq: number; epoch: string; size: number; remaining: number; type: string; blob: Blob; unsentId: string; unsentMark: number; parts: string[] } | null> {
      const [path] = [...(big.get(bookId)?.keys() ?? [])].sort((a, b) => orderOf(a) - orderOf(b))
      if (!path || !isLive(bookId)) return null
      const u = await db.unsent.get(unsentId('files', path))
      const found = u && (await read(path))
      if (!u || !found) return null
      const parts = await partsOf(found.blob)
      const remaining = [...(big.get(bookId) ?? [])].reduce((sum, [p, n]) => sum + (p === path ? 0 : n), found.blob.size)
      return { path, seq: entries.get(path)?.seq ?? 0, epoch: epoch ?? '', size: found.blob.size, remaining, type: found.type, blob: found.blob, unsentId: u.id, unsentMark: u.mark, parts }
    },
    /** 原生下载完成并核对大小、版本、epoch 与全部分片 SHA-256 后，写入本机内容库并标记离线可用 */
    async commitNativeDownload(path: string, opts: { expectedSeq: number; expectedEpoch?: string; expectedParts?: readonly string[]; blob: Blob }): Promise<boolean> {
      await ready()
      const e = entries.get(path)
      if (!e?.file) return false
      if (opts.expectedEpoch && epoch && opts.expectedEpoch !== epoch) return false
      if (opts.expectedSeq > 0 && e.seq !== opts.expectedSeq) return false
      if (opts.blob.size !== e.file.size) throw new ServerTrouble('broken')
      const actualParts = await partsOf(opts.blob)
      const expectedParts = opts.expectedParts?.length ? opts.expectedParts : e.file.parts
      if (actualParts.length !== expectedParts.length || actualParts.some((h, i) => h !== expectedParts[i])) {
        throw new ServerTrouble('broken')
      }
      await store(e, await decode(path, e.file.type, opts.blob))
      return entries.get(path)?.mine === e.seq
    },
    /**
     * 原生上传完成后回写：
     * - 严格校验 epoch 一致且 seq === from 时才推进游标（防止越过其他设备写入的中间版本号）
     * - 核对当前 unsent.mark 与文件分片摘要，若上传期间本机已写入同长度新版本，保留新的 unsent 与 big，绝不误清
     */
    async commitNativeUpload(
      path: string,
      opts: {
        seq: number
        from: number
        epoch: string
        expectedUnsentId?: string
        expectedUnsentMark?: number
        expectedParts?: readonly string[]
        expectedType?: string
      },
    ): Promise<boolean> {
      await ready()
      if (!opts.epoch || (epoch && opts.epoch !== epoch)) return false
      const u = await db.unsent.get(unsentId('files', path))
      const found = await read(path)
      if (!found) return false
      const currentParts = await partsOf(found.blob)
      const uploadedParts = opts.expectedParts?.length ? [...opts.expectedParts] : currentParts
      const sameContent = currentParts.length === uploadedParts.length && currentParts.every((h, i) => h === uploadedParts[i]) && (!opts.expectedType || found.type === opts.expectedType)
      const sameMark = !opts.expectedUnsentMark || (u?.id === (opts.expectedUnsentId ?? unsentId('files', path)) && u?.mark === opts.expectedUnsentMark)

      const file = { size: found.blob.size, type: opts.expectedType || found.type, parts: uploadedParts }
      await set([{ path, seq: opts.seq, file, mine: sameContent && sameMark ? opts.seq : -1 }])
      // 与 Web offer() 一致：只有游标连续且同 epoch 才前移，否则留待下次增量 pull 补齐中间版本
      if (opts.from >= 0 && seq === opts.from && epoch && opts.epoch === epoch) {
        await move(opts.seq, epoch)
      }
      if (u && sameContent && sameMark) {
        await clear(u)
        const bookId = bookOf(path)
        if (bookId) big.get(bookId)?.delete(path)
      }
      onChange([])
      return true
    },
    /** 原生上传遇到服务端 other 冲突时，按现有同步协议决策保留本机或拉取云端 */
    async commitNativeUploadConflict(path: string, otherJson: string): Promise<boolean> {
      await ready()
      const u = await db.unsent.get(unsentId('files', path))
      const found = await read(path)
      if (!u || !found) return false
      const parsed = JSON.parse(otherJson) as { file?: CloudFile }
      if (!parsed.file) return false
      await yields(u, found.row, parsed.file)
      return true
    },
    /** 从云端和本机彻底删掉一本书的文件 */
    forget: (bookId: string): Promise<void> =>
      manifest(bookId, async () => {
        if (!epoch) throw new ServerTrouble('broken')
        const inBook = (e: Held) => e.file && bookOf(e.path) === bookId
        const there = [...entries.values()].filter(inBook).map(({ path, seq }) => ({ path, seq }))
        // 只删用户确认时看到的版本。没收到答复、只删了一部分，都不能报成功。
        for (let i = 0; i < there.length; i += FILES_COUNT) {
          const some = there.slice(i, i + FILES_COUNT)
          const { dropped } = await remote.drop(epoch, some)
          const confirmed = new Set(dropped.map((d) => d.path))
          if (some.some((f) => !confirmed.has(f.path))) throw new ServerTrouble('broken')
        }
        await pull()
        if ([...entries.values()].some(inBook)) throw new ServerTrouble('broken')
        const prefix = `books/${bookId}/`
        await db.transaction('rw', db.files, db.unsent, db.pieces, async () => {
          await db.files.where('path').startsWith(prefix).delete()
          await db.pieces.where('path').startsWith(prefix).delete()
          await db.unsent.where('id').startsWith(unsentId('files', prefix)).delete()
        })
        big.delete(bookId)
        onChange([])
      }),
    epoch: () => epoch,
    seen: () => seq,
    /** 别的标签页里变了的 */
    heard(list: readonly Held[]): void {
      for (const e of list) entries.set(e.path, e)
    },
  }
}
export type FileSync = ReturnType<typeof createFileSync>
