import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { dataStore, getData, nameHere, SPACE, spaces } from '../data/index.ts'
import { queue } from '../engine/queue/index.ts'
import { holdRequests, requestsActive } from '../engine/send.ts'
import { player, usePlayer } from '../features/player/index.ts'
import { UpdatePrompt } from '../features/pwa/index.ts'
import { flushReaderForUpdate, restoreReaderAfterUpdate } from '../features/reader/index.ts'
import { flushNotes } from '../features/saving/index.ts'
import { useSettingsView } from '../features/settings/index.ts'
import { useShelf } from '../features/shelf/index.ts'
import { paths } from '../navigation.ts'
import { isAndroidNative, observeUpdates, updates } from '../platform/index.ts'

const key = nameHere('yuibook.update.state')
const storage = () => (isAndroidNative() ? localStorage : sessionStorage)
let saving = 0
const dirty = new Set<Element>()
function unsafeEdit() {
  for (const el of dirty) {
    if (!el.isConnected) {
      dirty.delete(el)
      continue
    }
    if (el.closest('[data-saved-note]')) continue
    if (el instanceof HTMLInputElement && !['text', 'file', 'password', 'email', 'url', 'search', 'number'].includes(el.type)) continue
    return true
  }
  return Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"],[aria-modal="true"]')).some((el) => !el.querySelector('[data-update-content],[data-saved-note],[data-update-hold]'))
}
async function save(target: string) {
  const serial = ++saving
  const path = location.pathname
  if (unsafeEdit() || useSettingsView.getState().keyShortcut) throw new Error('update.edit')
  holdRequests(true)
  const pending = queue.checkpoint()
  // 读取进度时也可能抛错，取消切换后仍收取已启动的队列结果。
  void pending.catch(() => undefined)
  const bookId = player.getState().bookId
  const book = getData().library.book(bookId)
  const point = player.checkpoint()
  const reader = flushReaderForUpdate()
  flushNotes()
  const end = Date.now() + 38000
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('update.busy')), 38000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
  while (requestsActive() && Date.now() < end && saving === serial) await new Promise((resolve) => setTimeout(resolve, 80))
  await dataStore.confirmed()
  if (requestsActive() || serial !== saving || spaces().now !== SPACE || path !== location.pathname || unsafeEdit()) throw new Error('update.busy')
  const { order, quote, filter, list, phoneSort, phoneStatus } = useShelf.getState()
  const snapshot = {
    target,
    current: updates.getState().current,
    path,
    inUpdates: path === paths.settings && useSettingsView.getState().section === 'updates',
    reader,
    bookId,
    point,
    sentence: point && book?.ids[point.index],
    recording: book?.recording?.audio.file,
    shelf: { order, quote, filter, list, phoneSort, phoneStatus },
    at: Date.now(),
    jobs: Object.values(queue.jobs.getState())
      .filter((j) => j.state === 'running' || j.state === 'waiting')
      .map((j) => [j.id, j.state, j.done]),
  }
  storage().setItem(key, JSON.stringify(snapshot))
}
function release() {
  saving++
  holdRequests(false)
  queue.releaseCheckpoint()
  try {
    storage().removeItem(key)
  } catch {
    /* 存储不可用时保留原画面 */
  }
}
export function restoreAfterUpdate() {
  try {
    const raw = storage().getItem(key)
    if (!raw) return
    const saved = JSON.parse(raw)
    storage().removeItem(key)
    if (!saved.target || Date.now() - saved.at > 7 * 86400000 || spaces().now !== SPACE) return
    if (saved.shelf) useShelf.setState(saved.shelf)
    if (saved.inUpdates && location.pathname === paths.settings) useSettingsView.setState({ open: 'page', section: 'updates' })
    if (saved.reader && location.pathname === saved.path) restoreReaderAfterUpdate(saved.reader)
    const book = getData().library.book(saved.bookId)
    if (saved.point && book && saved.sentence && book.ids[saved.point.index] === saved.sentence && book.recording?.audio.file === saved.recording) player.restorePoint(book.id, saved.point)
  } catch {
    /* 不可读取的暂存信息不影响正常启动 */
  }
}
export function UpdateGate() {
  const { pathname } = useLocation()
  const listening = usePlayer((s) => s.playing)
  const shortcut = useSettingsView((s) => !!s.keyShortcut || (s.section === 'keys' && !!s.open))
  const searching = useShelf((s) => s.searching)
  const inUpdates = useSettingsView((s) => !!s.open && s.section === 'updates')
  useEffect(() => {
    const capture = (event: Event) => {
      if (event.target instanceof Element) dirty.add(event.target)
    }
    document.addEventListener('input', capture, true)
    const off = observeUpdates(save, release)
    return () => {
      off()
      document.removeEventListener('input', capture, true)
    }
  }, [])
  return <UpdatePrompt eligible={!listening && !shortcut && !inUpdates && (pathname === paths.settings || (pathname === paths.shelf && !searching))} />
}
