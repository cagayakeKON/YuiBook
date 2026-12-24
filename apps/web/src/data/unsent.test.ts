import 'fake-indexeddb/auto'
import Dexie, { liveQuery } from 'dexie'
import { expect, test } from 'vitest'
import { Files } from './content/files.ts'

let n = 0
const open = () => new Files(`unsent${++n}`)
const waiting = async (db: Files) => (await db.unsent.toArray()).map((u) => u.id).sort()
const file = (path: string) => ({ path, data: 1 })

test('不管用哪种写法，改过的都记下来', async () => {
  const db = open()
  await db.files.put(file('a'))
  await db.files.bulkPut([file('b'), file('c')])
  await db.answers.add({ key: 'q', result: null, talks: [], model: '', cost: 0, madeAt: 1 })
  expect(await waiting(db)).toEqual(['answers/q', 'files/a', 'files/b', 'files/c'])
  await db.unsent.clear()
  await db.files.where('path').equals('a').modify({ data: 2 })
  await db.answers.update('q', { cost: 3 })
  await db.files.bulkDelete(['b'])
  expect(await waiting(db)).toEqual(['answers/q', 'files/a', 'files/b'])
  await db.unsent.clear()
  await db.files.clear()
  await db.answers.where('key').startsWith('q').delete()
  expect(await waiting(db)).toEqual(['answers/q', 'files/a', 'files/c'])
})
test('没有写成的不记；同一项再改，记号就换了', async () => {
  const db = open()
  await db
    .transaction('rw', db.files, async () => {
      await db.files.put(file('a'))
      throw new Error('stop')
    })
    .catch(() => undefined)
  expect(await waiting(db)).toEqual([])
  await db.files.put(file('a'))
  const first = await db.unsent.get('files/a')
  await db.files.put(file('a'))
  expect((await db.unsent.get('files/a'))?.mark).not.toBe(first?.mark)
})
test('从服务器拿来的不记，画面照样知道变了', async () => {
  const db = open()
  await db.open()
  const server = new Files(db.name, { fromServer: true })
  const seen: number[] = []
  const { unsubscribe } = liveQuery(() => db.files.count()).subscribe((count) => void seen.push(count))
  await new Promise((r) => setTimeout(r, 20))
  await server.files.put(file('a'))
  await new Promise((r) => setTimeout(r, 20))
  unsubscribe()
  expect(seen).toEqual([0, 1])
  expect(await waiting(db)).toEqual([])
})
test('以前存的东西，换成新的格式以后还在', async () => {
  const name = `unsent${++n}`
  const old = new Dexie(name)
  old.version(3).stores({ files: 'path', sounds: 'key, file', explains: 'key, madeAt', answers: 'key' })
  await old.table('files').put(file('books/a/source'))
  old.close()
  const db = new Files(name)
  expect(await db.files.count()).toBe(1)
  expect(await waiting(db)).toEqual([])
})
