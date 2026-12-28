import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useMatch } from 'react-router'
import { dataStore } from '../data/index.ts'
import { background, handleFailure } from '../errors.ts'
import { openImport } from '../features/import/index.ts'
import { lookup, useAskImage } from '../features/lookup/index.ts'
import { onPlaybackError, useSpeechMessages } from '../features/player/index.ts'
import { openLookupSheet } from '../features/reader/index.ts'
import { openSettings } from '../features/settings/index.ts'
import { isSound, openRecording } from '../features/sound/index.ts'
import { isReading, paths, useGo } from '../navigation.ts'
import { desktop } from '../platform/index.ts'
import { undoToast } from '../ui/index.ts'

const ERRORS = { 'player.blocked': 'blocked', 'player.away': 'away' } as const
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

const inDialog = () => document.querySelector('.MuiDialog-root') !== null
const isImage = (file: File) => file.type.startsWith('image/')

/** 整个应用都有的：拖文件进来、粘贴图片、键盘撤销、出错时说一声 */
export function useGlobalInput(): void {
  const { t } = useTranslation(['player', 'common'])
  const { pathname } = useLocation()
  const go = useGo()
  const bookId = useMatch(paths.read(':bookId'))?.params.bookId
  const askImage = useAskImage(bookId)
  useSpeechMessages(openSettings, bookId)
  /** 图片不管在哪里放进来，都是要查它。读书时开在旁边 */
  const openLookup = (image?: File) => {
    lookup.home()
    if (isReading(pathname)) openLookupSheet()
    else if (pathname !== paths.lookup) go(paths.lookup)
    if (image) askImage(image)
  }
  const latest = useRef(openLookup)
  const said = useRef('')
  /** 正在读哪一本 */
  const reading = useRef<string | undefined>(undefined)
  useEffect(() => {
    latest.current = openLookup
    said.current = t('common:message.undone')
    reading.current = bookId
  })
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault()
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented) return
      e.preventDefault()
      const files = [...(e.dataTransfer?.files ?? [])]
      const [file] = files
      if (!file || inDialog()) return
      const bridge = desktop()
      if (isImage(file)) latest.current(file)
      // 桌面版可以一次拖好几个，按顺序一个一个问。读着书时拖进录音，还是直接给这本书
      else if (bridge && !(reading.current && files.some(isSound))) void background(() => bridge.drop(files), { area: 'import', code: 'storage.read', level: 'error', visible: true })
      else if (!files.some(isSound)) openImport(file)
      // 录音和歌词要知道是哪本书的，所以只在读着的时候收
      else if (reading.current) openRecording(reading.current, files.filter(isSound))
    }
    const paste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find(isImage)
      if (!file || inDialog()) return
      e.preventDefault()
      latest.current(file)
    }
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing(e.target) && undoToast(said.current)) e.preventDefault()
      if (e.isComposing) return
      const bridge = desktop()
      if (bridge && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'o') {
        // 打字和弹窗开着时让开，也不让浏览器自己去打开文件
        e.preventDefault()
        if (!typing(e.target) && !inDialog() && !e.repeat) void background(() => bridge.filesPick(), { area: 'import', code: 'storage.read', level: 'error', visible: true })
        return
      }
      // 在哪里都可以按一下 / 或 Ctrl+K 就去查
      const wanted = e.key === '/' ? !e.ctrlKey && !e.metaKey && !e.altKey : (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
      if (wanted && !e.defaultPrevented && !typing(e.target) && !inDialog()) {
        e.preventDefault()
        latest.current()
      }
    }
    addEventListener('dragover', over)
    addEventListener('drop', drop)
    addEventListener('paste', paste)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('dragover', over)
      removeEventListener('drop', drop)
      removeEventListener('paste', paste)
      removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => onPlaybackError((code, cause) => handleFailure(cause, { area: 'player', level: 'error', code: 'playback.failed', message: t(`error.${ERRORS[code]}`) })), [t])
  useEffect(() => {
    const stop = dataStore.onSaveError((error) => handleFailure(error, { code: 'storage.write', area: 'storage', level: 'critical', retry: () => dataStore.retrySave() }))
    return () => void stop()
  }, [])
}
