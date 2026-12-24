import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { contentStore, dataStore, deleteSentence, editSentence, getData, mergeSentence, run, setAudio, setTiming, timingOf } from '../../data/index.ts'
import { startData } from '../../data/start.ts'
import { readSample } from '../../testing/shelf.ts'
import { markOf } from './ids.ts'
import { writeLrc } from './lrc.ts'
import { checkLyrics } from './lyrics.ts'
import { attachRecording, cleanRecordings, detachRecording, lyricsFor } from './recording.ts'

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})
const book = (id = 'rasho') => {
  const b = getData().library.book(id)
  if (!b) throw new Error(`没有这本书：${id}`)
  return b
}
beforeEach(() => void run(setAudio({ bookId: 'rasho', audio: null })))

const file = (name = 'my.mp3', text = 'x') => Object.assign(new Blob([text]), { name })
/** 每行隔十秒的歌词。去掉 skip 这几句 */
async function lyrics(skip: number[] = []) {
  const lines = book().sentences.flatMap((s, i) => (skip.includes(i) ? [] : [`[00:${String(i * 10).padStart(2, '0')}.00]${s?.text}`]))
  const blob = new Blob([lines.join('\n')])
  const { ok } = await checkLyrics(new Uint8Array(await blob.arrayBuffer()), await contentStore.loadText(book().record, book().record.chapters), 60)
  if (!ok) throw new Error('歌词应该对得上')
  return { file: blob, found: ok }
}

describe('配上录音', () => {
  test('另一页尚可撤销时，启动清理不删除录音，移除记录也要确认写入', async () => {
    await attachRecording({ book: book(), sound: { file: file('old.mp3'), duration: 60 }, lyrics: null })
    const old = book().recording?.audio
    const back = run(setAudio({ bookId: 'rasho', audio: null }))
    await dataStore.confirmed()
    const request = async (_: string, options: unknown, fn?: (lock: null) => Promise<void>) => (fn ? fn(null) : (options as () => Promise<void>)())
    const original = navigator
    vi.stubGlobal('navigator', { locks: { request } })
    try {
      await cleanRecordings()
      expect(await contentStore.has(`books/rasho/${old?.file}`)).toBe(true)
    } finally {
      vi.stubGlobal('navigator', original)
      back()
    }
    const fail = vi.spyOn(dataStore, 'confirmed').mockRejectedValueOnce(new Error('storage.unsaved'))
    try {
      await expect(detachRecording('rasho')).rejects.toThrow('storage.unsaved')
    } finally {
      fail.mockRestore()
    }
  })
  test('录音记录存盘失败时不能返回成功，清理也要保留前后两份文件', async () => {
    const attach = (name: string) => attachRecording({ book: book(), sound: { file: file(name), duration: 60 }, lyrics: null })
    await attach('old.mp3')
    const old = book().recording?.audio
    const fail = vi.spyOn(dataStore, 'confirmed').mockRejectedValue(new Error('storage.unsaved'))
    try {
      await expect(attach('new.mp3')).rejects.toThrow('storage.unsaved')
      const latest = book().recording?.audio
      await cleanRecordings()
      expect(await contentStore.list('books/rasho/audio/')).toEqual(expect.arrayContaining([`books/rasho/${old?.file}`, `books/rasho/${latest?.file}`]))
    } finally {
      fail.mockRestore()
    }
  })
  test('只有录音，没有歌词：按句子长短估计，并且说明是估计的', async () => {
    const undo = await attachRecording({ book: book(), sound: { file: file(), duration: 60 }, lyrics: null })
    const r = book().recording
    expect(r?.starts[0]).toBe(0)
    expect(r?.starts).toEqual([...(r?.starts ?? [])].sort((a, b) => a - b))
    expect(r?.duration).toBe(60)
    expect(r?.timed.every(Boolean)).toBe(true)
    expect(r && timingOf(r.audio)).toBe('estimate')

    // 关掉再打开，时间也还在
    const again = await contentStore.load(book().record)
    expect(Object.values(again.timing)[0]).toHaveLength(1)
    undo()
    expect(book().recording).toBeNull()
  })
  test('录音和歌词一起：时间来自歌词，歌词原样留着', async () => {
    const given = await lyrics([2])
    await attachRecording({ book: book(), sound: { file: file(), duration: 60 }, lyrics: given })
    const r = book().recording
    expect(r?.audio).toMatchObject({ name: 'my.mp3', timing: 'lyrics' })
    expect(r?.starts[3]).toBe(30)
    expect(r?.timed.slice(0, 4)).toEqual([true, true, false, true])
    const saved = await contentStore.file(`books/rasho/lyrics/${r?.audio.id}.lrc`)
    expect(await saved?.text()).toBe(await given.file.text())
    const again = await contentStore.load(book().record)
    expect(again.timing[r?.audio.id ?? '']?.[0]?.starts['c001-0004']).toBe(30)
  })
  test('先配录音，以后再补歌词：不用重新选录音，撤销就回到估计的时间', async () => {
    await attachRecording({ book: book(), sound: { file: file(), duration: 60 }, lyrics: null })
    const before = book().recording
    const undo = await attachRecording({ book: book(), sound: null, lyrics: await lyrics() })
    const after = book().recording
    expect(after?.audio.file).toBe(before?.audio.file)
    expect(after?.audio).toMatchObject({ name: 'my.mp3', timing: 'lyrics' })
    expect(after?.starts).toEqual([0, 10, 20, 30, 40, 50])
    undo()
    expect(book().recording).toEqual(before)
  })
  test('换了同名、同大小、同时长的录音，撤销能找回原文件和校对过的时间', async () => {
    const replace = (text: string) => attachRecording({ book: book(), sound: { file: file('same.mp3', text), duration: 60 }, lyrics: null })
    await replace('AAAA')
    run(setTiming({ bookId: 'rasho', sentenceId: 'c001-0001', start: 1 }))
    const before = book().recording
    const currentFile = async () => (await contentStore.file(`books/rasho/${book().recording?.audio.file}`))?.text()

    const undo = await replace('BBBB')
    const after = book().recording
    expect(await currentFile()).toBe('BBBB')
    undo()

    expect(await currentFile()).toBe('AAAA')
    expect(book().recording).toEqual(before)
    expect(after?.audio.file).not.toBe(before?.audio.file)
    expect(after?.audio.id).not.toBe(before?.audio.id)
    expect(after?.starts[0]).toBe(0)
    expect(before?.starts[0]).toBe(1)
  })
  test('没有录音，只有歌词，配不上', async () => {
    await expect(attachRecording({ book: book(), sound: null, lyrics: await lyrics() })).rejects.toThrow('audio.missing')
  })
})

describe('自己存出去的歌词，拿回来按编号对', () => {
  test('导出歌词时从原文补齐未读入的章，保留编辑后的句子，不把全书装进阅读缓存', async () => {
    const current = book()
    const text = '这里只改过这一句'
    const cold = { ...current, sentences: current.sentences.map((s, i) => (i === 0 && s ? { ...s, text } : undefined)) }
    const cached = vi.spyOn(dataStore, 'loadChapters')
    try {
      const exported = await lyricsFor(cold)
      expect(exported).toContain(text)
      expect(exported).toContain(current.sentences.at(-1)?.text)
      expect(cached).not.toHaveBeenCalled()
    } finally {
      cached.mockRestore()
    }
  })
  const packs = () => contentStore.loadText(book().record, book().record.chapters)
  const save = async () => writeLrc(book(), await markOf(await packs()))
  const read = async (text: string) => checkLyrics(new TextEncoder().encode(text), await packs(), 60)
  /** 存出去，再配上，时间应该一模一样 */
  async function again() {
    const before = book().recording
    const text = await save()
    const { ok, problem } = await read(text)
    expect(problem).toBeUndefined()
    if (!ok) return
    await attachRecording({ book: book(), sound: null, lyrics: { file: new Blob([text]), found: ok } })
    const after = book().recording
    expect(after?.edited).toBe(false)
    expect([after?.starts, after?.stops, after?.timed]).toEqual([before?.starts, before?.stops, before?.timed])
  }
  const change = (n: number, texts: string[]) => run(editSentence({ bookId: 'rasho', sentenceId: `c001-000${n}`, texts, translations: texts.map(() => ''), structure: '', words: [] }))
  const undos: (() => void)[] = []
  beforeEach(async () => {
    for (const undo of undos.splice(0).reverse()) undo()
    await attachRecording({ book: book(), sound: { file: file(), duration: 60 }, lyrics: await lyrics([4]) })
  })

  test('什么都没改', again)
  test('改过原文的字', async () => {
    undos.push(change(2, ['一人の下人が、羅生門の下で雪を見ていた。']))
    await again()
  })
  test('拆成两句，还调过第二段的时间', async () => {
    undos.push(change(2, ['一人の下人が、', '羅生門の下で雨やみを待っていた。']))
    run(setTiming({ bookId: 'rasho', sentenceId: 'c001-0002.2', start: 18 }))
    expect(book().recording?.starts[2]).toBe(18)
    await again()
  })
  test('合并过，删过', async () => {
    undos.push(run(mergeSentence({ bookId: 'rasho', sentenceId: 'c001-0002' })))
    undos.push(run(deleteSentence({ bookId: 'rasho', sentenceId: 'c001-0006' })))
    await again()
  })
  test('原文不是同一个版本，或者有一行没有编号，就退回比文字', async () => {
    const text = await save()
    const other = text.replace(/\[yui:v1 \w+\]/, '[yui:v1 0123456789abcdef0123]')
    expect((await read(other)).ok?.starts).toEqual((await read(text)).ok?.starts)
    const wrong = other.replace('雨やみ', '雪やみ')
    expect((await read(wrong)).problem?.code).toBe('lines')
    expect((await read(text.replace('雨やみ', '雪やみ').replace('[yui:c001-0001]\n', ''))).problem?.code).toBe('lines')
    // 编号都在，就不看文字
    expect((await read(text.replace('雨やみ', '雪やみ'))).ok?.lines).toBe(5)
  })
  test('时间倒退、比录音长，照样说得出来', async () => {
    const text = await save()
    expect((await read(text.replace('[00:10.00]', '[00:35.00]'))).problem).toMatchObject({ code: 'lines', lines: [{ why: 'time' }] })
    expect((await read(text.replace('[00:50.00]', '[05:50.00]'))).problem?.code).toBe('longer')
  })
})

test('下次打开时，删掉换掉的录音；正在用的、别的文件都留着', async () => {
  await attachRecording({ book: book(), sound: { file: file('old.mp3'), duration: 50 }, lyrics: null })
  const old = book().recording?.audio
  await attachRecording({ book: book(), sound: { file: file('new.mp3'), duration: 60 }, lyrics: await lyrics() })
  const now = book().recording?.audio
  await contentStore.put('books/rasho/text/c009.json', {})
  await contentStore.putFile('books/unknown/audio/user-1', file())
  await cleanRecordings()
  const left = await contentStore.list('books/')
  expect(left.filter((p) => p.includes(old?.id ?? '?') || p.includes(old?.file ?? '?'))).toEqual([])
  expect(left).toEqual(expect.arrayContaining([`books/rasho/${now?.file}`, `books/rasho/lyrics/${now?.id}.lrc`, `books/rasho/timing/${now?.id}/c001.json`, 'books/rasho/text/c009.json', 'books/unknown/audio/user-1']))
})

test('录音换成了别的设备上的那一份，这里还没有：手上的不删，也不能拿那一份配歌词', async () => {
  await attachRecording({ book: book(), sound: { file: file('mine.mp3'), duration: 50 }, lyrics: null })
  const mine = book().recording?.audio
  const undo = run(setAudio({ bookId: 'rasho', audio: { id: 'user-there', name: 'there.mp3', file: 'audio/user-there', duration: 70, timing: 'lyrics' } }))
  expect(book().recording).toBeNull()
  await cleanRecordings()
  expect(await contentStore.list('books/rasho/audio/')).toContain(`books/rasho/${mine?.file}`)
  await expect(attachRecording({ book: book(), sound: null, lyrics: await lyrics() })).rejects.toThrow('audio.missing')
  undo()
  expect(book().recording?.audio.id).toBe(mine?.id)
})
