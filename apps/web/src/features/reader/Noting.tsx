import { styled } from '@mui/material/styles'
import { createContext, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Sentence, sentenceDraft, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Icon, IconButton, Pressable } from '../../ui/index.ts'
import { size } from './look.ts'
import { NoteField, placeOf } from './parts.tsx'
import { reader, useReader } from './store.ts'

const Write = styled(Pressable)({
  flex: 'none',
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  minHeight: 32,
  margin: '0 -7px 0 auto',
  padding: '0 7px',
  borderRadius: corner.small,
  fontSize: size(13),
  fontWeight: 500,
  whiteSpace: 'nowrap',
  color: role('primary'),
  '&::after': { content: '""', position: 'absolute', inset: '-6px 0' },
})
const Text = styled('p')({ margin: 0, fontSize: size(14), lineHeight: 1.8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' })
const Editor = styled('div')({ '& .MuiInputBase-root': { minHeight: 96, padding: '11px 13px', alignItems: 'flex-start', borderRadius: corner.row, fontSize: size(15), lineHeight: 1.75, background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)` } })

/** 这一句的笔记：平时是一段字，要写的时候才变成输入框，写着就在存。菜单里的“写笔记”也到这里 */
export function useNoting(book: Book, s: Sentence) {
  const text = useData((x) => x.records.notes.get(sentenceDraft(placeOf(book, s)).id)?.text ?? '')
  const asked = useReader((x) => x.noting)
  const [editing, setEditing] = useState(asked > 0)
  // 还是这一句，又从菜单里选了一次
  const [seen, setSeen] = useState(asked)
  if (seen !== asked) {
    setSeen(asked)
    if (asked) setEditing(true)
  }
  const stop = () => {
    setEditing(false)
    reader.noted()
  }
  return { text, editing, stop }
}
type NotingState = ReturnType<typeof useNoting>

/** 右边一栏的是图标加两个字；手机上写过的只留图标 */
export function WriteNote({ noting, brief = false }: { noting: NotingState; brief?: boolean }) {
  const { t } = useTranslation('reader')
  if (noting.editing) return null
  if (brief && noting.text) return <IconButton testId={ids.reader.noteEdit} icon="edit" iconSize={20} edge="end" label={t('study.editNote')} onClick={reader.note} />
  return (
    <Write data-testid={ids.reader.noteEdit} onClick={reader.note}>
      <Icon name="edit" size={15} />
      {t(noting.text ? 'study.editNote' : 'menu.note')}
    </Write>
  )
}
/** 横竖屏使用两套输入框，切换时由同一次查句保留光标。 */
export interface NoteRange {
  id: string
  start: number
  end: number
}
export const NoteCursor = createContext<RefObject<NoteRange | null> | null>(null)
function Writing({ book, s, onDone }: { book: Book; s: Sentence; onDone(): void }) {
  const input = useRef<HTMLTextAreaElement>(null)
  const cursor = useContext(NoteCursor)
  const settings = useReader((x) => x.pop === 'settings' || x.pop === 'audioSettings')
  const focus = () => {
    const el = input.current
    if (!el || document.activeElement === el || settings) return
    el.focus({ preventScroll: true })
    const range = cursor?.current
    if (range?.id === s.id) el.setSelectionRange(range.start, range.end)
    else el.setSelectionRange(el.value.length, el.value.length)
    el.scrollIntoView({ block: 'nearest' })
  }
  // 点的那一下就要放进去，不然 iPad 不打开键盘
  useLayoutEffect(focus, [settings, s.id, cursor])
  useLayoutEffect(() => {
    const el = input.current
    if (!el || !cursor) return
    return () => {
      cursor.current = { id: s.id, start: el.selectionStart, end: el.selectionEnd }
    }
  }, [cursor, s.id])
  // 从菜单里来的：菜单关上时会把焦点放回原来的按钮，再拿回来一次。这一下离开不算写完了
  const asked = useReader((x) => x.noting)
  const settled = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每选一次放一次
  useEffect(() => {
    focus()
    settled.current = true
  }, [asked])
  // 软键盘把这里挤矮时，正在写的也要看得见
  useEffect(() => {
    const box = input.current?.closest('[data-study]')
    if (!box) return
    const watch = new ResizeObserver(() => {
      if (document.activeElement === input.current) input.current?.scrollIntoView({ block: 'nearest' })
    })
    watch.observe(box)
    return () => watch.disconnect()
  }, [])
  return (
    <Editor
      data-saved-note=""
      onBlur={(e) => {
        // 切到别的窗口再回来，还能接着写
        const { pop } = useReader.getState()
        if (pop === 'settings' || pop === 'audioSettings' || (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-reader-settings]'))) {
          const el = input.current
          if (el && cursor) cursor.current = { id: s.id, start: el.selectionStart, end: el.selectionEnd }
          return
        }
        if (settled.current && document.hasFocus()) onDone()
      }}
    >
      <NoteField book={book} s={s} inputRef={input} rows={3} />
    </Editor>
  )
}
export function NoteText({ book, s, noting }: { book: Book; s: Sentence; noting: NotingState }) {
  if (noting.editing) return <Writing book={book} s={s} onDone={noting.stop} />
  return noting.text ? <Text data-testid={ids.reader.noteText}>{noting.text}</Text> : null
}
