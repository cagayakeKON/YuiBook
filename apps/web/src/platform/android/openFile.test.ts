import { afterEach, expect, test, vi } from 'vitest'
import { bindFileOpen, incomingFile, type OpenFilePlugin } from './openFile.ts'

const uri = 'content://files/document/primary%3ADownload%2Fbook.lrc'
const origin = 'https://localhost'
const src = `${origin}/_capacitor_content_/files/document/primary%3ADownload%2Fbook.lrc`
afterEach(() => vi.unstubAllGlobals())

test.each([
  ['雨.EPUB', 'application/octet-stream', 'book', '雨.EPUB'],
  ['Rain.txt', 'text/plain', 'book', 'Rain.txt'],
  ['雨の駅.PDF', 'application/octet-stream', 'book', '雨の駅.PDF'],
  ['Rain', 'application/pdf', 'book', 'Rain.pdf'],
  ['雨.第一章.M4B', 'audio/mp4', 'audio', '雨.第一章.M4B'],
  ['Rain.m4a', 'application/octet-stream', 'audio', 'Rain.m4a'],
  ['primary:Download/雨.LRC', 'text/plain', 'lyrics', '雨.LRC'],
  ['Rain', 'application/epub+zip', 'book', 'Rain.epub'],
  ['Rain', 'text/x-lrc', 'lyrics', 'Rain.lrc'],
  ['Rain', 'audio/x-m4b', 'audio', 'Rain.m4b'],
])('从系统打开 %s (%s)', (name, type, kind, fileName) => {
  expect(incomingFile({ name, type, uri })).toMatchObject({ kind, name: fileName })
})

test('没有读权限、非内容地址、非目标文件和超大书籍不会开始读取，录音另算', () => {
  for (const info of [{}, { uri: 'file:///private/data.txt', name: 'data.txt' }, { uri, name: 'file.docx', type: 'text/plain' }, { uri, name: '13' }]) {
    expect(incomingFile(info)).toEqual({ error: 'unreadable' })
  }
  const size = 201 * 1024 * 1024
  for (const name of ['big.epub', 'big.pdf']) expect(incomingFile({ uri, name, size })).toEqual({ error: 'tooBig' })
  expect(incomingFile({ uri, name: 'big.m4b', size })).toMatchObject({ kind: 'audio' })
})

test('等选好书才读取录音，保留文件名，校验完整性并支持取消', async () => {
  const fetch = vi.fn(async () => new Response('audio'))
  vi.stubGlobal('window', { Capacitor: { convertFileSrc: () => src } })
  vi.stubGlobal('location', { origin })
  vi.stubGlobal('fetch', fetch)
  const file = incomingFile({ uri, name: '雨.m4b', size: 5 })
  const broken = incomingFile({ uri, name: '雨.m4b', size: 8 })
  if ('error' in file || 'error' in broken) throw new Error('missing file')
  expect(fetch).not.toHaveBeenCalled()
  const { signal } = new AbortController()
  const selected = await file.read(signal)
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ href: src }), expect.objectContaining({ signal }))
  expect(selected).toMatchObject({ name: '雨.m4b', type: 'audio/mp4', size: 5 })
  expect(await selected.text()).toBe('audio')
  await expect(broken.read(signal)).rejects.toThrow('Incomplete')
})

test('临时挂载不取冷启动事件，已启动时可再收同一个文件，卸载后解除监听', async () => {
  const remove = vi.fn()
  let emit = () => {}
  const plugin: OpenFilePlugin = {
    addListener: vi.fn((_name, receive) => {
      emit = () => receive({ uri, name: 'book.lrc' })
      emit()
      return { remove }
    }),
  }
  vi.stubGlobal('window', { Capacitor: { getPlatform: () => 'android', Plugins: { OpenFile: plugin } } })
  const receive = vi.fn()
  bindFileOpen(receive)()
  const stop = bindFileOpen(receive)
  await Promise.resolve()
  await Promise.resolve()
  expect(plugin.addListener).toHaveBeenCalledOnce()
  expect(receive).toHaveBeenCalledOnce()
  emit()
  stop()
  emit()
  expect(receive).toHaveBeenCalledTimes(2)
  expect(remove).toHaveBeenCalledOnce()
})
