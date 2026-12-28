import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { Files } from '../content/files.ts'
import { unsentId, unsentOf } from '../unsent.ts'
import { createCloudTable } from './cloudTable.ts'
import { createFileSync } from './files.ts'

describe('P0-2 原生上传游标连续性与同长度并发修改保护', () => {
  test('本机游标 100 时服务端返回 from=102, seq=103，绝不跳过 101/102；同长度新版本修改不被误清', async () => {
    const id = Date.now()
    const filesDb = new Files(`yuibook-test-files-${id}`)
    const cloudTable = createCloudTable(`yuibook-test-cloud-${id}`)
    await cloudTable.move('files', 100, 'ep-1')

    const sync = createFileSync(
      filesDb,
      cloudTable,
      {
        pull: async () => ({ epoch: 'ep-1', seq: 100, files: [], more: false }),
        save: async () => ({ state: 'saved', seq: 101, from: 100 }),
        drop: async () => ({ from: 100, to: 100, dropped: [] }),
        putPart: async () => undefined,
        getPart: async () => new Uint8Array(),
      },
      {
        isLive: () => true,
        isUsed: () => true,
        keepsMine: async () => true,
        onArrive: () => undefined,
        onChange: () => undefined,
      },
    )
    await sync.open()
    expect(sync.seen()).toBe(100)

    const path = 'books/b1/audio/rec.mp3'
    const v1 = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    await filesDb.files.put({ path, data: v1.buffer, type: 'audio/mpeg' })
    const u1 = unsentOf('files', path)
    await filesDb.unsent.put(u1)

    // 1. 服务端返回 from=102, seq=103（中间有其他设备写入 101/102）-> 游标必须停在 100
    const ok1 = await sync.commitNativeUpload(path, {
      seq: 103,
      from: 102,
      epoch: 'ep-1',
      expectedUnsentId: u1.id,
      expectedUnsentMark: u1.mark,
      expectedType: 'audio/mpeg',
    })
    expect(ok1).toBe(true)
    expect(sync.seen()).toBe(100)
    expect(await filesDb.unsent.get(unsentId('files', path))).toBeUndefined()
    expect(await sync.canStreamCopy(path, v1.length)).toBe(true)
    expect(await sync.canStreamCopy(path, v1.length + 1)).toBe(false)

    // 2. 上传期间本机被替换为“同长度不同内容”的新版本 v2 -> 提交旧上传不得清除新的 unsent
    const v2 = new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9])
    await filesDb.files.put({ path, data: v2.buffer, type: 'audio/mpeg' })
    const u2 = unsentOf('files', path)
    await filesDb.unsent.put(u2)
    expect(await sync.canStreamCopy(path, v2.length)).toBe(false)
    const ok2 = await sync.commitNativeUpload(path, {
      seq: 101,
      from: 100,
      epoch: 'ep-1',
      expectedUnsentId: u1.id,
      expectedUnsentMark: u1.mark - 1,
      expectedType: 'audio/mpeg',
    })
    expect(ok2).toBe(true)
    // 游标连续 (from=100 === seen=100) 时前移到 101
    expect(sync.seen()).toBe(101)
    // 但新的 unsent u2 必须完整保留，不能被旧上传误清
    expect((await filesDb.unsent.get(unsentId('files', path)))?.mark).toBe(u2.mark)
    expect(await sync.canStreamCopy(path, v2.length)).toBe(false)
  })
})
