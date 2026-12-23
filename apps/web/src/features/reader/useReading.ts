import { type MouseEvent, type PointerEvent, type RefObject, type TouchEvent, useCallback, useEffect, useRef } from 'react'
import { type Book, bodyOf, firstChapter, getData, openBook, positionOf, run, setProgress, useSettings } from '../../data/index.ts'
import { player, prepareAudio, setLoop, usePlayer } from '../player/index.ts'
import { clearSelection, readSelection } from './SelectionNote.tsx'
import { reader, useReader } from './store.ts'
import type { Position } from './usePages.ts'

const SAVE_PAUSE = 300
/** 打开书时回到上次的地方，读的时候随时记下来 */
export function useProgress(book: Book): void {
  const { id } = book
  useEffect(() => {
    prepareAudio(book)
  }, [book])
  useEffect(() => {
    run(openBook({ bookId: id }))
    const s = player.getState()
    if (s.playing && s.bookId !== id) player.stop()
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = (at: string | null) => {
      const now = getData().library.book(id)
      if (!now) return
      // 回到扉页等于从头读；只是在看彩页、版权页，就不改进度
      const start = bodyOf(now).from
      const onPlate = !useReader.getState().chapter || useReader.getState().chapter === firstChapter(now)?.id
      const sentenceId = at ?? (onPlate && positionOf(getData(), now) > start ? now.ids[start] : undefined)
      if (sentenceId) run(setProgress({ bookId: id, sentenceId }))
      player.place(id, Math.max(0, now.indexOf(at)))
    }
    player.place(id, Math.max(0, getData().library.book(id)?.indexOf(useReader.getState().at) ?? 0))
    const stop = useReader.subscribe((s2, old) => {
      if (s2.at === old.at) return
      clearTimeout(timer)
      timer = setTimeout(save, SAVE_PAUSE, s2.at)
    })
    return () => {
      stop()
      if (timer) {
        clearTimeout(timer)
        save(useReader.getState().at)
      }
    }
  }, [id])
}

/** 画面跟着声音走。解析开着时，解析也跟着换 */
export function useFollow(book: Book, side: boolean, position: Position): { on: number; playing: boolean; aside: boolean; reading: number } {
  const { playing, index, aside } = usePlayer((s) => ({ playing: s.playing && s.bookId === book.id && s.clips === null, index: s.index, aside: s.aside }))
  const one = usePlayer((s) => s.one)
  const show = useRef(position.show)
  show.current = position.show
  const following = playing && !one
  useEffect(() => {
    const id = book.ids[index]
    if (!following || !id) return
    const { open, correcting } = useReader.getState()
    if (correcting) {
      reader.place(id)
      return
    }
    if (open && side) {
      if (open.id !== id) reader.open(id)
    } else {
      if (open && open.id !== id) reader.close()
      reader.place(id)
      // 就是从点开的这一句读起的，它已经在眼前了
      if (open?.id === id) return
    }
    // 解析开合以后再找位置，那时才量得准
    requestAnimationFrame(() => show.current(index))
  }, [following, index, book, side])
  return { on: following && !aside ? index : -1, playing, aside: playing && aside, reading: index }
}

interface Input {
  track: RefObject<HTMLElement | null>
  book: Book
  /** 眼前是一页一页的。往下滚时，上下键留给滚动 */
  paged: boolean
  /** 横着划一下就翻页 */
  swipes: boolean
  position: Position
  onToggle(): void
  onMark(): void
  onEscape(): void
  onPlain(): void
}
const typing = (el: EventTarget | null) => el instanceof Element && el.closest('input, textarea, select, [role=dialog], [role=menu]') !== null
const SWIPE = 48

/** 在正文上点、选字、翻页，和键盘上的操作 */
export function useReadingInput({ track, book, paged, swipes, position, onToggle, onMark, onEscape, onPlain }: Input) {
  const latest = useRef({ book, paged, position, onToggle, onMark, onEscape })
  latest.current = { book, paged, position, onToggle, onMark, onEscape }
  const touch = useRef<{ x: number; y: number } | null>(null)
  const pointer = useRef('')

  const grab = useCallback(() => {
    const selection = track.current && readSelection(track.current, latest.current.book)
    if (selection) reader.select(selection)
  }, [track])
  // 手机和平板上选字用的是系统的手柄，拖手柄时没有普通的点击，只能听选区的变化。
  // 等的这一会儿里画面可能重画（正在播放、刚滚动过），不能因此就不等了
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const changed = () => {
      clearTimeout(timer)
      if (pointer.current === 'touch') timer = setTimeout(grab, 350)
    }
    document.addEventListener('selectionchange', changed)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', changed)
    }
  }, [grab])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { book: b, paged: still, position: p } = latest.current
      const s = useReader.getState()
      const command = e.ctrlKey || e.metaKey
      if (document.querySelector('.MuiModal-root:not([aria-hidden=true]):not(.MuiModal-hidden)')) return
      if (command && e.key.toLowerCase() === 'f' && !s.correcting) {
        e.preventDefault()
        if (s.pop !== 'find') reader.toggle('find')
        return
      }
      if (e.key === 'Escape') return latest.current.onEscape()
      if (typing(e.target) || s.correcting) return
      if (e.key === '/' || (command && e.key.toLowerCase() === 'k')) {
        e.preventDefault()
        return reader.lookUp(true)
      }
      if (command || e.altKey) return
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button')) return
      const step = (d: number) => {
        const { playing, index } = player.getState()
        const from = playing ? index : Math.max(0, b.indexOf(s.at))
        player.playBeside(b.id, from, d)
      }
      if (e.key === 'ArrowRight') p.turn(1)
      else if (e.key === 'ArrowLeft') p.turn(-1)
      else if (e.key === ' ') latest.current.onToggle()
      else if (still && e.key === 'ArrowUp') step(-1)
      else if (still && e.key === 'ArrowDown') step(1)
      else if (e.key === 'l') setLoop(!useSettings.getState().loop)
      else if (e.key === 'b') latest.current.onMark()
      else return
      e.preventDefault()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  /**
   * 点一句：看解释，要不要读、读多少看设置。
   * 正在连续听时，点别的句子就从那里接着听，点正在读的这句就停下来看。设成不读的，点哪句都停下来看。
   */
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (getSelection()?.isCollapsed === false) return
    if (target.closest('[data-inline]')) {
      // 竖屏的解释盖在原句的地方。点里面的词是要细看，等于点正在读的这句
      const { playing, one } = player.getState()
      if (playing && !one && target.closest('[data-gloss]')) player.stop()
      return
    }
    const el = target.closest<HTMLElement>('[data-sentence]')
    if (!el) {
      reader.quiet()
      return onPlain()
    }
    const s = book.sentences[Number(el.dataset.sentence)]
    if (!s) return
    const w = target.closest<HTMLElement>('[data-word]')?.dataset.word
    const word = w === undefined ? null : Number(w)
    const { playing, one, index, bookId, clips } = player.getState()
    const { tap } = useSettings.getState()
    const mine = playing && bookId === book.id && !clips
    const following = mine && !one
    reader.quiet()
    if (following && index !== s.index && tap !== 'quiet') {
      if (tap === 'onward') reader.open(s.id, word)
      return player.playBook(book.id, s.index)
    }
    if (following || (mine && tap === 'quiet')) player.stop()
    const same = useReader.getState().open?.id === s.id
    if (!same || word !== null) reader.open(s.id, word)
    if (same || following || tap === 'quiet') return
    player.playBook(book.id, s.index, tap === 'once' ? { one: true } : {})
  }
  return {
    text: {
      onClick,
      onDoubleClick: (e: MouseEvent) => (e.target as Element).closest('[data-sentence]') && !(e.target as Element).closest('[data-inline]') && clearSelection(),
      onPointerDown: (e: PointerEvent) => {
        pointer.current = e.pointerType
      },
      onPointerUp: (e: PointerEvent) => {
        if (!(e.target as Element).closest('[data-inline]')) setTimeout(grab, 30)
      },
      onContextMenu: (e: MouseEvent) => {
        const id = (e.target as Element).closest<HTMLElement>('[data-sentence]')?.dataset.id
        if (!id || (e.target as Element).closest('[data-inline]') || pointer.current !== 'mouse' || getSelection()?.isCollapsed === false) return
        e.preventDefault()
        reader.menu({ id, place: { x: e.clientX, y: e.clientY } })
      },
      onTouchStart: (e: TouchEvent) => {
        const t = e.touches[0]
        touch.current = t ? { x: t.clientX, y: t.clientY } : null
      },
      onTouchEnd: (e: TouchEvent) => {
        const from = touch.current
        const t = e.changedTouches[0]
        if (!swipes || !from || !t || getSelection()?.isCollapsed === false) return
        const dx = t.clientX - from.x
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(t.clientY - from.y) * 1.5) position.turn(dx < 0 ? 1 : -1)
      },
    },
  }
}
