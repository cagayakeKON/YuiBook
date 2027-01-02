import { type MouseEvent, type PointerEvent, type RefObject, type TouchEvent, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { type Book, bodyOf, firstChapter, getData, hasLetters, keepLastPicture, openBook, positionOf, restartBook, run, setProgress, useBackgroundPlayback, useSettings, wordText } from '../../data/index.ts'
import { usesVolumeKeys } from '../../engine/playback.ts'
import { loadWordTable } from '../../engine/text/facts.ts'
import { takePlay } from '../../navigation.ts'
import { bindReaderVolume, deviceKind } from '../../platform/index.ts'
import { lookup } from '../lookup/index.ts'
import { player, prepareAudio, setLoop, usePlayer } from '../player/index.ts'
import { wordOf } from './dom.ts'
import { withRuby } from './placing.ts'
import { completeWord, type Held, heldAt, readSelection } from './SelectionNote.tsx'
import { type ReaderState, reader, useReader, watchRecut } from './store.ts'
import type { Drag, Position } from './usePages.ts'

const SAVE_PAUSE = 300
export let flushReaderForUpdate: () => Stop | undefined = () => undefined
/** 停在哪里：存进度要用的几样 */
type Stop = Pick<ReaderState, 'at' | 'ended' | 'chapter' | 'edge' | 'picture'>
const stopOf = ({ at, ended, chapter, edge, picture }: ReaderState): Stop => ({ at, ended, chapter, edge, picture })
/** 刚离开的那本书。等一下再停，因为开发时 React 会把每个画面拆下来又马上装回去 */
let left: { bookId: string; timer: ReturnType<typeof setTimeout> } | null = null
function settle(bookId?: string) {
  if (!left) return
  const { bookId: from, timer } = left
  clearTimeout(timer)
  left = null
  if (from !== bookId) player.leave(from, useBackgroundPlayback.getState().on)
}
/** 打开书时回到上次的地方，读的时候随时记下来 */
export function useProgress(book: Book): void {
  const { id } = book
  useEffect(() => {
    prepareAudio(book)
  }, [book])
  // 点一句的时候，词性和重音已经查得到
  useEffect(() => void loadWordTable(book.lang.code), [book.lang.code])
  useEffect(() => {
    settle(id)
    run(openBook({ bookId: id }))
    const s = player.getState()
    if (s.playing && s.bookId !== id) player.stop()
    const mySession = useReader.getState().bookId === id ? useReader.getState().session : -1
    let timer: ReturnType<typeof setTimeout> | undefined
    /** 本次阅读会话最后确认呈现过的位置；严格绑定当前书与会话，防止卸载补写或目标未显示时跨书/错位覆盖 */
    let seen: Stop | null = null
    /** 眼前只有图时另外记下是哪一张；有字就去掉，以进度为准。要在存好进度以后 */
    const keepPicture = ({ chapter, picture }: Stop) => {
      const { library, records } = getData()
      const now = library.book(id)
      const where = chapter ?? (now && firstChapter(now)?.id)
      if (now) keepLastPicture(id, records.progress.get(id)?.sentenceId ?? null, picture && where ? { chapter: where, block: picture } : null)
    }
    const save = (snap: Stop) => {
      const now = getData().library.book(id)
      if (!now) return
      // 回到扉页等于从头读；只是在看彩页、版权页，就不改进度，停在哪张图另外记
      const onPlate = !snap.chapter || snap.chapter === firstChapter(now)?.id
      // 看完了最后一句，就算读完；不然只有一两页的书永远停在这一页的第一句
      const sentenceId = snap.ended ? now.ids[bodyOf(now).to - 1] : snap.at
      if (sentenceId) run(setProgress({ bookId: id, sentenceId, on: deviceKind() }))
      else if (onPlate && !snap.edge && positionOf(getData(), now) >= 0) run(restartBook({ bookId: id }))
      keepPicture(snap)
      player.place(id, Math.max(0, now.indexOf(snap.at)))
    }
    const schedule = (snap: Stop) => {
      seen = snap
      clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        if (seen) save(seen)
      }, SAVE_PAUSE)
    }
    player.place(id, Math.max(0, getData().library.book(id)?.indexOf(useReader.getState().at) ?? 0))
    // 从书架上点的播放：进来就念，不等整章画完。没有读过的从正文第一句开始
    if (takePlay(id) && !player.getState().playing) {
      const now = getData().library.book(id)
      const at = now ? positionOf(getData(), now) : -1
      if (now) player.playBook(id, at < 0 ? bodyOf(now).from : at)
    }
    const current = useReader.getState()
    if (current.bookId === id && current.session === mySession && current.confirmed) {
      if (current.at && getData().records.progress.get(id)?.sentenceId !== current.at) schedule(stopOf(current))
      else keepPicture(current)
    }
    const stop = useReader.subscribe((s2, old) => {
      if (s2.bookId !== id || (mySession >= 0 && s2.session !== mySession)) return
      if (!s2.confirmed) {
        // 新跳转目标尚未真正显示，取消针对未到达位置的挂起保存，保留此前最后确认位置
        return
      }
      if (s2.at === old.at && s2.picture === old.picture && s2.ended === old.ended && s2.confirmed === old.confirmed) return
      const snap = stopOf(s2)
      if (s2.confirmed !== old.confirmed && s2.at && getData().records.progress.get(id)?.sentenceId === s2.at && !s2.ended) {
        seen = snap
        keepPicture(snap)
        return
      }
      schedule(snap)
    })
    flushReaderForUpdate = () => {
      const current = useReader.getState()
      if (!current.confirmed || current.bookId !== id) throw new Error('reader.busy')
      if (timer && seen) {
        clearTimeout(timer)
        timer = undefined
        save(seen)
      }
      return stopOf(current)
    }
    return () => {
      flushReaderForUpdate = () => undefined
      stop()
      if (timer && seen) {
        clearTimeout(timer)
        timer = undefined
        save(seen)
      } else {
        clearTimeout(timer)
      }
      settle()
      left = { bookId: id, timer: setTimeout(settle, 0) }
    }
  }, [id])
}

/** 打开书就看得到结尾的，多看一会儿才算读完 */
const LINGER = 8000
/** 看到正文最后一个字，这本书就读完了。正在听的话，要听到最后一句 */
export function useEnded(seen: boolean): void {
  const moved = useReader((s) => s.moved)
  useEffect(() => {
    if (!seen || moved) {
      reader.end(seen)
      return
    }
    const id = setTimeout(() => reader.end(true), LINGER)
    return () => clearTimeout(id)
  }, [seen, moved])
}

/** 画面跟着声音走。解析开着时，解析也跟着换 */
export function useFollow(book: Book, side: boolean, position: Position, playing: boolean): { on: number; aside: boolean; reading: number } {
  const { index, aside } = usePlayer((s) => ({ index: s.index, aside: s.aside }))
  const one = usePlayer((s) => s.one)
  const show = useRef(position.show)
  show.current = position.show
  const following = playing && !one
  useEffect(() => {
    const id = book.ids[index]
    if (!following || !id) return
    const { open, correcting, noting, pop } = useReader.getState()
    // 换句不能打断输入或把仍在操作的设置面板收掉。播放本身照常前进。
    if (noting || (open && (pop === 'settings' || pop === 'audioSettings' || pop === 'sound'))) return
    if (correcting) {
      reader.place(id)
      return
    }
    if (open && (side || useSettings.getState().sentenceAction === 'both')) {
      if (open.id !== id) reader.follow(id)
    } else {
      if (open && open.id !== id) reader.close()
      reader.place(id)
      // 就是从点开的这一句读起的，它已经在眼前了
      if (open?.id === id) return
    }
    // 解析开合以后再找位置，那时才量得准
    requestAnimationFrame(() => show.current(index))
  }, [following, index, book, side])
  return { on: (playing || player.pausedIndex(book.id) >= 0) && !aside ? index : -1, aside: playing && aside, reading: index }
}

/** 词重新切过以后，点中的还是原来那个地方 */
export const useRecut = (bookId: string): void => useLayoutEffect(() => watchRecut(bookId), [bookId])

interface Input {
  track: RefObject<HTMLElement | null>
  book: Book
  /** 眼前是一页一页的。往下滚时，上下键留给滚动 */
  paged: boolean
  /** 横着划一下就翻页 */
  swipes: boolean
  position: Position
  /** 页面跟着手指走。往下滚时没有 */
  drag: Drag | null
  onToggle(): void
  onMark(): void
  onEscape(): void
  onPlain(): void
}
const typing = (el: EventTarget | null) => el instanceof Element && el.closest('input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]') !== null
const SWIPE = 48
/** 拖过屏幕的这么多，或者甩得够快（每毫秒几像素），松手就翻过去 */
const FAR = 0.22
const QUICK = 0.35
interface Finger {
  x: number
  y: number
  /** 一开始往哪边动，就一直算哪边 */
  way: 'across' | 'down' | null
  /** 最近一小段的位置和时间，用来看松手时有多快 */
  last: { x: number; at: number }
  speed: number
}

let volumeSession = Date.now()

/** 把翻页资格预先同步给 Android。按键到达时再核对一次，防止操作已切走的书。 */
function useVolumeTurns(bookId: string, latest: RefObject<Pick<Input, 'track' | 'position'>>) {
  useEffect(() => {
    const eligible = () => {
      const s = useReader.getState()
      const track = latest.current.track.current
      if (!track?.isConnected || s.bookId !== bookId || s.pop || s.correcting || s.lookingUp || s.menu || s.actions || s.open || s.selection) return false
      if (document.hidden || typing(document.activeElement) || usesVolumeKeys(player.getState()) || getSelection()?.isCollapsed === false) return false
      return !document.querySelector('.MuiModal-root:not([aria-hidden=true]):not(.MuiModal-hidden),[aria-modal=true]:not([aria-hidden=true])')
    }
    const keys = bindReaderVolume(++volumeSession, (delta) => {
      if (eligible()) latest.current.position.turn(delta, 'instant')
    })
    if (!keys) return
    const sync = () => keys.update(eligible())
    const refresh = () => keys.update(eligible(), true)
    const unbind = [player.subscribe(sync), useReader.subscribe(sync)]
    const modals = new MutationObserver(sync)
    modals.observe(document.body, { childList: true })
    document.addEventListener('visibilitychange', refresh)
    document.addEventListener('selectionchange', sync)
    document.addEventListener('focusin', sync)
    document.addEventListener('focusout', sync)
    window.addEventListener('focus', refresh)
    window.addEventListener('native-insets', refresh)
    sync()
    return () => {
      keys.dispose()
      for (const off of unbind) off()
      modals.disconnect()
      document.removeEventListener('visibilitychange', refresh)
      document.removeEventListener('selectionchange', sync)
      document.removeEventListener('focusin', sync)
      document.removeEventListener('focusout', sync)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('native-insets', refresh)
    }
  }, [bookId, latest])
}

/** 在正文上点、选字、翻页，和键盘上的操作 */
export function useReadingInput({ track, book, paged, swipes, position, drag, onToggle, onMark, onEscape, onPlain }: Input) {
  const tapped = useReader((s) => (s.selection?.tapped ? s.selection : null))
  useLayoutEffect(() => {
    const hit = tapped?.words[0]
    const root = track.current
    if (!root || !hit) return
    const token = wordOf(root, hit.sentence, hit.n)
    if (!token) return void reader.quiet()
    token.dataset.tapped = ''
    const close = () => {
      if (useReader.getState().selection === tapped) reader.quiet()
    }
    const visible = new IntersectionObserver(([entry]) => {
      if (entry && !entry.isIntersecting) close()
    })
    visible.observe(token)
    // 点击前一帧尚未派发的 scroll 事件，不能收起刚点开的词。
    const top = root.scrollTop
    const moved = () => {
      if (Math.abs(root.scrollTop - top) > 1) close()
    }
    root.addEventListener('scroll', moved)
    window.addEventListener('resize', close)
    return () => {
      delete token.dataset.tapped
      visible.disconnect()
      root.removeEventListener('scroll', moved)
      window.removeEventListener('resize', close)
    }
  }, [track, tapped])
  const latest = useRef({ track, book, paged, position, onToggle, onMark, onEscape, onPlain })
  latest.current = { track, book, paged, position, onToggle, onMark, onEscape, onPlain }
  useVolumeTurns(book.id, latest)
  const touch = useRef<Finger | null>(null)
  const pointer = useRef('')
  /** 最后点在哪里。拖系统的手柄时收不到，就用按下去的地方 */
  const spot = useRef({ x: 0, y: 0 })
  /** 刚按下去的那个词。选区用过一次就放掉，后面拖手柄时不再看它 */
  const held = useRef<Held | null>(null)
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)

  const grab = useCallback(() => {
    // 鼠标是一个字一个字拖的，要几个字就是几个字
    if (track.current && pointer.current !== 'mouse' && getSelection()?.isCollapsed === false) {
      completeWord(track.current, held.current)
      held.current = null
    }
    const selection = track.current && readSelection(track.current, latest.current.book, { ...spot.current, by: pointer.current === 'touch' ? 'touch' : 'mouse' })
    // 补成整个词以后，选区的变化会再来一次，内容和刚才的一样，不用再打开一遍
    if (selection && JSON.stringify(selection) !== JSON.stringify(useReader.getState().selection)) reader.select(selection)
  }, [track])
  // 手机和平板上选字用的是系统的手柄，拖手柄时没有普通的点击，只能听选区的变化。
  // 等的这一会儿里画面可能重画（正在播放、刚滚动过），不能因此就不等了
  useEffect(() => {
    const changed = () => {
      if (pointer.current !== 'touch') return
      clearTimeout(pending.current)
      pending.current = setTimeout(grab, 350)
    }
    document.addEventListener('selectionchange', changed)
    return () => {
      clearTimeout(pending.current)
      document.removeEventListener('selectionchange', changed)
    }
  }, [grab])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return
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
        lookup.visit()
        return reader.lookUp(true)
      }
      if (command || e.altKey) return
      // 正文只有一个 Tab 停靠点。移动时完全不解释，Enter 才授权查看这一句。
      if (e.target === latest.current.track.current && !s.pop && !s.selection && !e.shiftKey && ['j', 'k', 'Enter'].includes(e.key)) {
        e.preventDefault()
        const here = s.at ? b.indexOf(s.at) : p.visible()
        const index = here + (e.key === 'j' ? 1 : e.key === 'k' ? -1 : 0)
        const id = b.ids[index]
        if (!id) return
        if (player.getState().playing) player.stop()
        latest.current.onPlain()
        if (e.key === 'Enter') reader.open(id)
        else reader.goTo(id, true)
        requestAnimationFrame(() => {
          latest.current.position.show(index)
          latest.current.track.current?.focus({ preventScroll: true })
        })
        return
      }
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button')) return
      const step = (d: number) => {
        const { playing, index } = player.getState()
        const from = playing ? index : Math.max(0, b.indexOf(s.at))
        player.playBeside(b.id, from, d)
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') p.turn(1, 'instant')
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') p.turn(-1, 'instant')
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

  /** 轻点和选字独立。只有明确选择「朗读且详解」才同时执行这两个动作。 */
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (getSelection()?.isCollapsed === false) return
    const el = target.closest<HTMLElement>('[data-sentence]')
    if (!el) {
      if (!useReader.getState().pop) reader.close()
      else reader.quiet()
      return onPlain()
    }
    const s = book.sentences[Number(el.dataset.sentence)]
    if (!s) return
    const token = target.closest<HTMLElement>('[data-word]')
    const w = token?.dataset.word
    const word = w === undefined ? null : Number(w)
    const { playing, index, bookId } = player.getState()
    const { tap, sentenceAction } = useSettings.getState()
    const mine = playing && bookId === book.id
    if (sentenceAction === 'word') {
      const prev = useReader.getState().selection
      const same = prev?.tapped && prev.id === s.id && prev.words[0]?.n === word
      const text = word !== null && s.words[word] ? wordText(s, s.words[word]) : ''
      onPlain()
      if (same || !token || word === null || !hasLetters(text)) return reader.quiet()
      const rects = [...token.getClientRects()].filter((r) => r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight)
      const ruby = [...token.querySelectorAll('rt')].flatMap((rt) => [...rt.getClientRects()])
      if (rects.length) reader.select({ tapped: true, id: s.id, text, words: [{ sentence: s.index, n: word }], rects: withRuby(rects, ruby), at: { x: e.clientX, y: e.clientY, by: pointer.current === 'touch' ? 'touch' : 'mouse' } })
      return
    }
    reader.quiet()
    onPlain()
    if (sentenceAction === 'none') return
    if (sentenceAction === 'actions') {
      const rects = [...el.getClientRects()].filter((r) => r.width && r.height && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight)
      const hit = rects.find((r) => r.top <= e.clientY && r.bottom >= e.clientY && r.left <= e.clientX && r.right >= e.clientX)
      // 注音在字的上面，也不能盖住
      const ruby = [...el.querySelectorAll('rt')].flatMap((rt) => [...rt.getClientRects()])
      // 很长的一句，放在点的那一行旁边
      if (rects.length) reader.actions({ id: s.id, word, rects: withRuby(rects.length > 5 && hit ? [hit] : rects, ruby), at: { x: e.clientX, y: e.clientY, by: pointer.current === 'touch' ? 'touch' : 'mouse' } })
      return
    }
    if (sentenceAction === 'listen') {
      reader.close()
      if (mine && index === s.index) player.stop()
      else player.playBook(book.id, s.index, tap === 'onward' ? {} : { one: true })
      return
    }
    reader.open(s.id, { near: word })
    if (sentenceAction === 'explain' || (mine && index === s.index)) {
      if (mine) player.stop()
      return
    }
    player.playBook(book.id, s.index, tap === 'onward' ? {} : { one: true })
  }
  return {
    text: {
      onClick,
      onPointerDown: (e: PointerEvent) => {
        clearTimeout(pending.current)
        pointer.current = e.pointerType
        held.current = heldAt(e.target as Element)
        spot.current = { x: e.clientX, y: e.clientY }
      },
      onPointerUp: (e: PointerEvent) => {
        spot.current = { x: e.clientX, y: e.clientY }
        if (e.pointerType !== 'touch') pending.current = setTimeout(grab, 30)
      },
      onContextMenu: (e: MouseEvent) => {
        const id = (e.target as Element).closest<HTMLElement>('[data-sentence]')?.dataset.id
        if (!id || pointer.current !== 'mouse' || getSelection()?.isCollapsed === false) return
        e.preventDefault()
        reader.menu({ id, place: { x: e.clientX, y: e.clientY } })
      },
      onTouchStart: (e: TouchEvent) => {
        const t = e.touches[0]
        // 两指是放大，不是翻页
        if (touch.current?.way === 'across') drag?.drop(0)
        touch.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY, way: null, last: { x: t.clientX, at: e.timeStamp }, speed: 0 } : null
      },
      onTouchMove: (e: TouchEvent) => {
        const f = touch.current
        const t = e.touches[0]
        if (!drag || !swipes || !f || !t) return
        // 按住了在选字
        if (getSelection()?.isCollapsed === false) {
          if (f.way === 'across') drag.drop(0)
          touch.current = null
          return
        }
        const [dx, dy] = [t.clientX - f.x, t.clientY - f.y]
        if (!f.way && Math.hypot(dx, dy) > 10) f.way = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'across' : 'down'
        if (f.way !== 'across') return
        const time = e.timeStamp - f.last.at
        if (time > 0) f.speed = (t.clientX - f.last.x) / time
        f.last = { x: t.clientX, at: e.timeStamp }
        drag.drag(dx)
      },
      onTouchEnd: (e: TouchEvent) => {
        const from = touch.current
        const t = e.changedTouches[0]
        touch.current = null
        if (!swipes || !from || !t) return
        const dx = t.clientX - from.x
        if (drag && from.way === 'across') {
          // 停住了再松手，不算甩
          const speed = e.timeStamp - from.last.at > 80 ? 0 : from.speed
          const thrown = Math.abs(speed) > QUICK && Math.sign(speed) === Math.sign(dx)
          const against = Math.abs(speed) > QUICK && !thrown
          return drag.drop(!against && (thrown || Math.abs(dx) > innerWidth * FAR) ? (dx < 0 ? 1 : -1) : 0)
        }
        if (from.way === 'down' || getSelection()?.isCollapsed === false) return
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(t.clientY - from.y) * 1.5) position.turn(dx < 0 ? 1 : -1)
      },
      onTouchCancel: () => {
        if (touch.current?.way === 'across') drag?.drop(0)
        touch.current = null
      },
    },
  }
}
