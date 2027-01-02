import { StyledEngineProvider, styled } from '@mui/material/styles'
import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router'
import { appearance, type Book, bodyOf, type Chapter, cancelNeighborLoads, cloud, dataStore, firstChapter, flushLastPages, getData, lastPictureOf, loadAround, type Paper, positionOf, readerLayers, readerPaper, type Sentence, setSettings, useData, useReaderImmersive, useSettings } from '../../data/index.ts'
import { follow, useSync } from '../../data/sync/index.ts'
import { editSentenceDialog } from '../../dialogs.tsx'
import { canPage, chosenRatio, clampRatio, computeLayout, isSide, PAGE_MIN, PANEL_MIN, sideRatio, UNSET } from '../../engine/layout.ts'
import { onExit, useQuotes } from '../../engine/quotes.ts'
import { background } from '../../errors.ts'
import { leftBook, paths, type ReadTarget, useGo } from '../../navigation.ts'
import { setReaderImmersive, syncNativeSystemBars } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, fonts, motion, paperInk, paperStyle, role, SAFE_BOTTOM, SAFE_TOP, SHEET_LEAVE, theme, visuallyHidden } from '../../theme/index.ts'
import { BlankBook, Button, Leaving, Pressable, toast, useBackLayers, usePageColors, useReadingPopups, useToastLift, useToastOpen, useToastPlace } from '../../ui/index.ts'
import { type Explaining, useAutoAsk, useExplain } from '../explain/index.ts'
import { LookupSheet, lookup, ResultPlace } from '../lookup/index.ts'
import { player, useIsPlaying, usePlayer } from '../player/index.ts'
import { PrepareLink } from '../prepare/index.ts'
import { Correction, SoundPanel, useCorrectionRequest } from '../sound/index.ts'
import { Bookmarks } from './Bookmarks.tsx'
import { BriefAnalysis } from './BriefAnalysis.tsx'
import { ChapterPull } from './ChapterPull.tsx'
import { Contents, Preparing } from './Contents.tsx'
import { sentenceOf, wordOf } from './dom.ts'
import { FindInBook } from './FindInBook.tsx'
import { Flow } from './Flow.tsx'
import { COMPACT, Header, hasFoot, PageEdges, PageFoot } from './Header.tsx'
import { releaseImages } from './images.ts'
import { markedWords } from './marked.ts'
import { NoteCursor, type NoteRange } from './Noting.tsx'
import { Plate, PlateRoom } from './Plate.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { percentShown } from './percent.ts'
import { ReadingSettings } from './ReadingSettings.tsx'
import { clearSelection, closeSelection, SelectionNote, SentenceActions } from './SelectionNote.tsx'
import { SentenceMenu } from './SentenceMenu.tsx'
import { SideAnalysis } from './SideAnalysis.tsx'
import { SplitAnalysis } from './SplitAnalysis.tsx'
import { anchorWord, reader, useReader } from './store.ts'
import { useBookmarks, useMarked } from './useBookmarks.ts'
import { useElsewhere } from './useElsewhere.ts'
import { useKeepFocus } from './useKeepFocus.ts'
import { type Position, usePages } from './usePages.ts'
import { useEnded, useFollow, useProgress, useReadingInput, useRecut } from './useReading.ts'
import { useRuns } from './useRuns.ts'
import { useScroll } from './useScroll.ts'
import { useFontsVersion, useKeyboardInset, useViewport } from './useViewport.ts'
import { elementBounds, revealOffset } from './visible.ts'

/** 卡片外的书页仍能左右翻动，轻触收起卡片。 */
const Dismiss = styled(Pressable)({ position: 'absolute', inset: 'calc(68px + env(safe-area-inset-top,0px)) 0 0', borderRadius: 0, touchAction: 'pan-y pinch-zoom', zIndex: 4, background: '#0002', width: '100%' })

/** 由本次查句持有请求。展开、旋转和切换布局只更换下层画面。 */
function Analysis({ book, s, auto, children }: { book: Book; s: Sentence; auto: boolean; children: (ex: Explaining) => ReactNode }) {
  const ex = useExplain(book, s, auto ? 'read' : 'paused')
  const caret = useRef<NoteRange | null>(null)
  return <NoteCursor value={caret}>{children(ex)}</NoteCursor>
}

/** 翻页时一章的字排成很宽的一条。用 clip 而不是 hidden：hidden 只是看不见，选字、按 Tab 时浏览器还是会把整个画面往左滚 */
const Stage = styled('main')({ position: 'fixed', inset: 0, overflow: 'clip', background: role('surface'), color: role('on-surface'), '&[data-beside]': { background: role('paper') } })
const Announce = styled('span')(visuallyHidden)
/** 开着解析时只画正文这一栏，后面的页不能从解析边缘露出来。 */
const PageFrame = styled('div')({ position: 'absolute', inset: 0, overflow: 'clip', '&[data-beside]': { right: 'var(--panel)' } })
const Track = styled('div')({
  position: 'absolute',
  inset: 0,
  transition: `transform .32s ${motion.page}`,
  '&[data-still]': { transition: 'none' },
  '&:focus-visible': { outline: 'none' },
  // 安全区留在滚动容器外，书眉收起、按键翻屏后也不能让文字滚进系统栏。
  '&[data-scroll]': { top: SAFE_TOP, bottom: SAFE_BOTTOM, right: 'var(--panel)', overflow: 'hidden auto', overscrollBehaviorY: 'none', overflowAnchor: 'none', scrollbarWidth: 'none', transition: 'none' },
})

function Reader({ book, first }: { book: Book; first: Chapter }) {
  const { t } = useTranslation(['common', 'sound', 'reader'])
  const go = useGo()
  // 固定纸色保持到下一次开书，跟随主题由页面的颜色变量即时更新。
  const [paper, setPaper] = useState(() => readerPaper.current(appearance(useSettings.getState().theme)))
  const [layers, setLayers] = useState(readerLayers.current)
  const immersive = useReaderImmersive()
  useLayoutEffect(() => {
    if (!immersive) return
    setReaderImmersive(true)
    return () => setReaderImmersive(false)
  }, [immersive])
  const dialogColors = useMemo(() => (layers.dialogs ? paperStyle(paper) : undefined), [layers.dialogs, paper])
  useReadingPopups(dialogColors)
  const choosePaper = (mode: Paper) => {
    readerPaper.choose(mode, appearance(useSettings.getState().theme))
    setPaper(mode)
  }
  useLayoutEffect(() => {
    if (paper === 'theme') syncNativeSystemBars(appearance(useSettings.getState().theme) === 'dark')
    else syncNativeSystemBars(paper === 'dark', paperInk[paper].backgroundColor)
    return () => syncNativeSystemBars(appearance(useSettings.getState().theme) === 'dark')
  }, [paper])
  const shown = useReader((s) => s.chapter)
  const chapter = book.chapters.find((c) => c.id === shown) ?? first
  const previous = book.chapters[chapter.index - 1]
  const next = book.chapters[chapter.index + 1]
  /** 扉页放在正文第一章的前面 */
  const plate = chapter === first
  const viewport = useViewport()
  const loaded = useFontsVersion()
  const { zoom, ruby, bookFace, wideTurning, tallTurning, learnedTap, sentenceAction, playerBar, analysisMode } = useSettings()
  const [query, setQuery] = useState('')
  const panelRatio = useSettings((s) => s.panelRatio)
  const stageRef = useRef<HTMLElement>(null)
  const open = useReader((s) => s.open)
  const highlight = useReader((s) => s.highlight)
  const turn = useReader((s) => s.openTurn)
  const auto = useAutoAsk(turn, book)
  const pop = useReader((s) => s.pop)
  const actions = useReader((s) => s.actions)
  const selection = useReader((s) => s.selection)
  const correcting = useReader((s) => s.correcting)
  const correctAt = useReader((s) => s.correctAt)
  useCorrectionRequest(book.id, reader.correct)
  const lookingUp = useReader((s) => s.lookingUp)
  const at = book.indexOf(useReader((s) => s.at))
  const confirmed = useReader((s) => s.confirmed)
  const session = useReader((s) => s.session)
  const ended = useReader((s) => s.ended)
  const openIndex = open ? book.indexOf(open.id) : -1
  const isOpen = openIndex >= 0
  const side = isSide(viewport.width, viewport.height)
  /** 上一次画的时候解析还关着。转屏幕换过来的不算刚点开 */
  const shut = useRef(true)
  /** 书已经打开了。之后才出来的播放条有进场的动作 */
  const arrived = useRef(false)
  useEffect(() => {
    arrived.current = true
  }, [])
  useLayoutEffect(() => {
    shut.current = !isOpen
  }, [isOpen])
  useKeepFocus(side)
  const keyboard = useKeyboardInset(viewport.height)
  // 夹好书签的提示出来时，封面上“怎么翻页”那一句先让开，不叠在一起
  const toasting = useToastOpen()
  const paged = (side ? wideTurning : tallTurning) === 'pages' && canPage(viewport.width, viewport.height)
  const settingsOpen = pop === 'settings' || pop === 'audioSettings'
  const beside = side && (isOpen || (settingsOpen && viewport.width >= PAGE_MIN + PANEL_MIN))
  const expanded = useReader((s) => s.expanded)
  const fromBrief = useReader((s) => s.fromBrief)
  const brief = analysisMode === 'inline' || analysisMode === 'peek'
  const [fallback, setFallback] = useState('')
  const placement = [turn, openIndex, viewport.width, viewport.height, zoom, ruby].join('/')
  const onFallback = useCallback(() => setFallback(placement), [placement])
  const mode = side ? 'side' : !brief ? analysisMode : expanded ? 'split' : analysisMode === 'inline' && fallback !== placement ? 'inline' : 'peek'
  const bottomSheet = isOpen && (mode === 'split' || mode === 'peek')
  const canCollapse = !!open && !side && brief && fromBrief
  // 手机滑动正文时留着原句的解释。竖屏平板仍在原句离屏或翻页时收起。
  const phone = viewport.width < theme.breakpoints.values.sm
  // 快速滑出视口时会先触发译注位置重算。临时变成速览后仍按这次手动滑动收起。
  const annotation = !side && analysisMode === 'inline' && !expanded
  const closeOnMove = annotation || (!side && !phone && mode !== 'card')
  const anchored = useReader((s) => s.anchor !== null)
  const playing = useIsPlaying(book.id)
  const [override, setOverride] = useState<boolean | null>(null)
  const [linger, setLinger] = useState(false)
  const [barPreference, setBarPreference] = useState(playerBar)
  if (barPreference !== playerBar) {
    setBarPreference(playerBar)
    setOverride(null)
    setLinger(false)
  }
  useEffect(() => {
    if (playing) {
      if (!bottomSheet) setLinger(true)
      return
    }
    if (!linger || bottomSheet) return
    const id = setTimeout(() => {
      setLinger(false)
      if (playerBar === 'auto') setOverride(null)
    }, 2500)
    return () => clearTimeout(id)
  }, [playing, linger, playerBar, bottomSheet])
  const visible = override ?? (playerBar === 'always' || (playerBar === 'auto' && (playing || linger)))
  const wantsBar = visible || pop === 'sound'
  const bar = !bottomSheet && wantsBar
  const toggleBar = () => {
    if (bottomSheet) reader.close()
    else reader.quiet()
    setOverride(!bar)
  }
  // 竖屏翻页打开详解时隐藏底部播放条，但保持打开前的预留高度，避免正文高度跳变重分页
  const baseReserve = side || playerBar === 'always' || (paged && wantsBar)
  const [heldReserve, setHeldReserve] = useState<boolean | null>(null)
  if (bottomSheet && heldReserve === null) setHeldReserve(baseReserve)
  if (!bottomSheet && heldReserve !== null) setHeldReserve(null)
  const reservePlayer = bottomSheet ? (heldReserve ?? baseReserve) : side || playerBar === 'always' || (paged && bar)
  const ratio = sideRatio(panelRatio, viewport.width)
  const previewing = beside && !isOpen
  const layout = useMemo(() => {
    const input = { ...viewport, open: beside, reservePlayer, paged, zoom, ruby: book.lang.readingAbove && ruby, ratio }
    return previewing ? computeLayout({ ...input, previewSize: computeLayout({ ...input, open: false }).fontSize }) : computeLayout(input)
  }, [viewport, beside, reservePlayer, paged, zoom, ruby, ratio, book.lang, previewing])
  const track = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const tip = (sentenceAction === 'actions' || sentenceAction === 'explain' || sentenceAction === 'both') && !learnedTap && !isOpen && !!book.record.sample && plate && !!book.sentences[first.from]?.translation
  // 提示消失时不把正文往上提。下次进书不再占这一行，排版也不能复用有提示时记下的那一页。
  const [reserveTip, setReserveTip] = useState(tip)
  if (tip && !reserveTip) setReserveTip(true)
  const shape = `${bookFace}/${ruby}${plate && reserveTip ? '/tip' : ''}`
  // 换字体以后行长会变
  const version = `${loaded}/${shape}`
  const pinnedSentences = useCallback(() => {
    const s = useReader.getState()
    const list: number[] = []
    // 手机上滚远后，解释可以继续看，原句所在的正文块可以正常回收。
    for (const sid of [phone ? s.anchor?.id : s.open?.id, s.highlight, s.at]) {
      const idx = book.indexOf(sid)
      if (idx >= 0) list.push(idx)
    }
    return list
  }, [book, phone])
  const flow = useRuns({ track, book: book.id, lang: book.lang.code, chapter, at: () => book.indexOf(useReader.getState().at), pinnedSentences, paged, plate, layout, style: shape, version })
  /** 从第几份画起 */
  const { from } = flow
  const pages = usePages({ track, book, chapter, previous, next, plate, layout, version, flow, closeOnMove })
  const scroll = useScroll({ track, book, chapter, previous, next, plate: plate && !from, layout, active: !paged, version, flow, closeOnMove, annotation })
  const position: Position = paged ? pages : scroll
  const alignSheet = bottomSheet && (!phone || anchored) ? mode : null
  // 翻页模式中只移动正在看的那页，不改分栏和页码，关掉自动复位。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 同句换词点开时 turn 会递增，需要按新锚点词重新避让
  useLayoutEffect(() => {
    const page = frame.current
    const root = track.current
    if (!page || !root || !paged || !alignSheet) return
    const reveal = () => {
      page.style.translate = ''
      const sheet = page.parentElement?.querySelector('[data-analysis-sheet]')
      if (!sheet) return
      const within = { left: 0, right: layout.width }
      const line = elementBounds(sentenceOf(root, openIndex, flow.runs), within)
      if (!line) return
      const word = elementBounds(wordOf(root, openIndex, anchorWord(useReader.getState()), flow.runs), within)
      const by = Math.max(0, revealOffset({ top: layout.top, bottom: sheet.getBoundingClientRect().top }, line, word, { top: 0, bottom: 20 }))
      if (by > 0) page.style.translate = `0 -${by}px`
    }
    reveal()
    const sheet = page.parentElement?.querySelector('[data-analysis-sheet]')
    const watch = new ResizeObserver(reveal)
    if (sheet) watch.observe(sheet)
    return () => {
      watch.disconnect()
      page.style.translate = ''
    }
  }, [alignSheet, paged, openIndex, turn, layout.top, layout.width, flow.runs])
  // 往下滚时也一样：拖高了、解释写出来以后变高了，原句还要看得见
  const keep = useRef(scroll.reveal)
  keep.current = scroll.reveal
  const previousMode = useRef(mode)
  useLayoutEffect(() => {
    const changed = previousMode.current !== mode
    previousMode.current = mode
    const sheet = alignSheet && !paged && track.current?.closest('[data-reader-stage]')?.querySelector('[data-analysis-sheet]')
    if (!sheet) return
    if (changed) keep.current(true)
    let last = sheet.getBoundingClientRect().height
    const watch = new ResizeObserver(() => {
      const now = sheet.getBoundingClientRect().height
      if (Math.abs(now - last) < 0.5) return
      last = now
      keep.current(true)
    })
    watch.observe(sheet)
    return () => watch.disconnect()
  }, [alignSheet, paged, mode])
  usePageColors(book.record.look)
  // 两页时放在书眉中间空着的地方，开着解析时放在解析的底边，都不盖正文
  useToastPlace(!side ? 'reader' : layout.panel ? 'reader-panel' : layout.two ? 'reader-top' : 'reader', layout.panel ? viewport.width - layout.panel / 2 : undefined)
  // 不盖住下面那一行翻页的按钮
  useToastLift(!bottomSheet && hasFoot(layout))
  useProgress(book)
  useRecut(book.id)
  const { on, aside, reading } = useFollow(book, side, position, playing)
  // 正在读印在插图里的字这类原文没有的内容：没有句子可以标，说一声
  useEffect(() => {
    if (aside) toast(t('sound:aside'))
  }, [aside, t])
  const paused = usePlayer(() => player.pausedIndex(book.id))
  const now = playing ? reading : at < 0 ? chapter.from : at
  const audioIndex = paused >= 0 ? paused : now
  useEffect(() => dataStore.pin(book.id, chapter.id), [book.id, chapter.id])
  // 这一章做好了就读进来，前后各准备一章
  // 还在云端、这次没有拿到的，连上以后再拿
  const synced = useSync((s) => (chapter.blocks ? null : s.at))
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只看是哪一章、做好了没有
  useEffect(() => {
    if (!chapter.done) return
    let active = true
    void background(
      () => loadAround(book.id, chapter.index),
      () => ({ area: 'reader', level: 'error', code: 'reader.chapter', recovering: !active, message: t(cloud.has(`books/${book.id}/text/${chapter.id}.json`) ? 'error.cloud' : 'error.chapter') }),
    )
    return () => {
      active = false
    }
  }, [book.id, chapter.id, chapter.done, next?.done, synced])
  // 别的设备做好的解释、朗读，和还没有拿来的几章，在后面慢慢拿
  useEffect(() => follow(book.id), [book.id])
  useEffect(
    () => () => {
      cancelNeighborLoads()
      flushLastPages()
      releaseImages()
    },
    [],
  )
  // 当目标正文真正渲染到视口（非空白、章节已载入）时，确认本次会话的阅读位置可安全保存
  useLayoutEffect(() => {
    if (confirmed || !flow.ready || flow.blank || !chapter.blocks) return
    if (useReader.getState().bookId === book.id) reader.confirm(book.id, session)
  }, [confirmed, session, flow.ready, flow.blank, chapter.blocks, book.id])

  const toggle = () => (playing ? player.stop() : paused >= 0 ? player.resume() : player.playBook(book.id, position.visible()))
  const overCover = plate && !flow.blank && (paged ? pages.page === flow.platePage : scroll.atTop && !from)
  const onPlate = overCover && at < 0 && !playing
  const progress = percentShown(book, now, { onPlate, ended })
  const calm = scroll.calm && !playing && !keyboard && !actions && !pop && !bottomSheet
  const bookmarks = useBookmarks(book)
  const chapterBookmarks = useMemo(() => bookmarks.all.filter((m) => m.index >= chapter.from && m.index < chapter.from + chapter.count), [bookmarks.all, chapter.from, chapter.count])
  // 停在扉页上，就算在正文的开头
  const inView = (index: number) => position.inView(index) || (onPlate && index === chapter.from)
  const marked = useMarked(chapterBookmarks, inView, [at, openIndex, bottomSheet, onPlate, layout, version, chapter.blocks, flow.from, flow.to, pages.page, pages.pages, scroll.offset, calm, keyboard])
  // 只有图的一章，没有句子可以夹
  const canMark = !!chapter.blocks && chapter.count > 0
  const mark = () => {
    if (!canMark) return
    scroll.wake()
    if (marked.length > 1) reader.show('bookmarks')
    else if (marked.length) bookmarks.remove(marked)
    else bookmarks.add(position.visible())
  }
  const latest = useRef(position)
  latest.current = position
  const goTo = (index: number) => {
    const id = book.ids[index]
    if (!id) return
    if (player.getState().playing) player.stop()
    reader.goTo(id)
    requestAnimationFrame(() => latest.current.show(index))
  }
  useElsewhere(book, chapter, inView, goTo)
  /** 停在后面时，扉页仅在首页或第 0 块挂载时显示 */
  const withPlate = plate && (paged ? !flow.blank && flow.platePage !== null && (pages.page === flow.platePage || flow.from === 0) : !from)
  const [atStart, atEnd] = [pages.atStart && !previous, pages.atEnd && !next]
  const enabled = useQuotes((s) => s.on)
  // 只在停稳后量完整可见的句子。退出路径不做布局读取，也不等模型。
  const stable = useRef<{ index: number; text: string }[]>([])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 翻页、重排、定位均使旧快照过期
  useEffect(() => {
    stable.current = []
    const node = track.current
    const viewport = frame.current
    if (!enabled || !confirmed || !flow.ready || flow.blank || onPlate || bottomSheet || !node || !viewport) return
    function capture() {
      if (!node || !viewport || document.visibilityState !== 'visible') return
      const bounds = viewport.getBoundingClientRect()
      const lines = []
      for (const el of node.querySelectorAll<HTMLElement>('[data-sentence]')) {
        const index = Number(el.dataset.sentence)
        const chapterHere = book.chapterAt(index)
        if (chapterHere?.kind !== 'body' || el.closest('[data-style=heading]') || !latest.current.inView(index)) continue
        const s = book.sentences[index]
        if (!s || s.text === chapterHere.title) continue
        const rects = Array.from(el.getClientRects())
        if (rects.length && rects.every((b) => b.width && b.height && b.left >= bounds.left && b.right <= bounds.right && b.top >= bounds.top && b.bottom <= bounds.bottom)) lines.push({ index, text: s.text })
      }
      stable.current = lines
    }
    let timer: ReturnType<typeof setTimeout>
    const reset = () => {
      clearTimeout(timer)
      stable.current = []
      if (document.visibilityState === 'visible') timer = setTimeout(capture, 1800)
    }
    reset()
    node.addEventListener('scroll', reset)
    document.addEventListener('visibilitychange', reset)
    return () => {
      clearTimeout(timer)
      node.removeEventListener('scroll', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [enabled, confirmed, flow.ready, flow.blank, layout, pages.page, chapter.id, at, book, onPlate, bottomSheet])
  const back = () => {
    if (enabled && document.visibilityState === 'visible') onExit(book, stable.current)
    cancelNeighborLoads()
    flushLastPages()
    flow.fold()
    go(paths.shelf, { book: book.id })
  }
  useLayoutEffect(() => leftBook, [])
  // 短文的末句可能只是解释下方的下文。当前明确点开的句子或定位命中仍在眼前时，以它为准。
  const end = bodyOf(book).to - 1
  const [seenEnd, setSeenEnd] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面变了才重新量
  useLayoutEffect(() => {
    const here = end >= chapter.from && end < chapter.from + chapter.count && !!chapter.blocks
    const selected = openIndex >= 0 ? openIndex : book.indexOf(highlight)
    const focused = selected >= 0 && selected !== end && position.inView(selected)
    setSeenEnd(!onPlate && here && (playing ? reading === end : !focused && position.passed(end)))
  }, [end, at, playing, reading, openIndex, highlight, bottomSheet, layout, version, chapter, flow.from, flow.to, pages.page, pages.pages, scroll.offset, calm, keyboard, onPlate])
  useEnded(seenEnd)
  /** 关掉最上面的一层 */
  const closeTop = () => {
    const s = useReader.getState()
    if (s.correcting) reader.correct(false)
    else if (s.pop === 'audioSettings') reader.show('sound')
    else if (s.pop || s.selection || s.actions) closeSelection()
    else if (canCollapse) reader.expand(false)
    else reader.close()
  }
  useBackLayers((correcting ? 1 : 0) + (pop === 'audioSettings' ? 2 : pop || selection || actions ? 1 : 0) + (canCollapse ? 2 : isOpen ? 1 : 0), closeTop)
  const { text } = useReadingInput({
    track,
    book,
    paged,
    swipes: paged,
    position,
    drag: paged ? pages : null,
    onToggle: toggle,
    onMark: mark,
    onPlain: scroll.wake,
    onEscape: closeTop,
  })
  const sentence = book.sentences[openIndex]
  const learned = !!sentence?.translation
  useEffect(() => {
    if (learned && !learnedTap) setSettings({ learnedTap: true })
  }, [learned, learnedTap])
  const listen = (index: number) => {
    reader.quiet()
    player.playBook(book.id, index)
  }
  const listenOnce = (index: number) => player.playBook(book.id, index, { one: true })
  const edit = () => sentence && editSentenceDialog.open({ bookId: book.id, sentenceId: sentence.id })
  const showSheet = useCallback(() => reader.lookUp(true), [])
  // 查东西时先停下声音，放开选中的字。选区留着的话，过一会儿又会当成刚选中，在面板后面多开一层
  useEffect(() => {
    if (!lookingUp) return
    clearSelection()
    if (player.getState().playing) player.stop()
  }, [lookingUp])

  const step = (delta: number) => {
    const target = book.ids[openIndex + delta]
    if (!target) return
    if (player.getState().playing) player.stop()
    reader.open(target, { expanded })
    requestAnimationFrame(() => latest.current.show(openIndex + delta))
  }
  const style = {
    '--player-space': bar ? '104px' : '0px',
    '--reading-tail': bottomSheet ? '88vh' : '40vh',
    '--keyboard': `${Math.max(0, keyboard - (viewport.height - innerHeight))}px`,
    '--panel': `${layout.panel}px`,
    '--width': `${layout.width}px`,
    '--height': side ? `${layout.height}px` : `calc(${layout.height}px - ${SAFE_BOTTOM})`,
    '--pad': `${layout.pad}px`,
    '--top': `${layout.top}px`,
    '--plate': `${layout.plate}px`,
    '--font': `${layout.fontSize}px`,
    '--panel-font': `${layout.panelFont}px`,
    '--line': layout.lineHeight,
    '--columns': paged ? (layout.two ? 2 : 1) : 'auto',
    ...(bookFace === 'sans' ? { '--reading-font': fonts.gothic } : {}),
    fontFamily: bookFont(book.lang),
  } as CSSProperties
  const shared = { book, chapter, plate, ruby, on, highlight, action: book.indexOf(actions?.id), actionTip: sentenceAction === 'actions' }
  const whole = <PrepareLink book={book} chapter={chapter} />
  const chosen = { word: open?.word ?? null, phrase: open?.phrase ?? null, span: open?.span, turn }
  const marks = markedWords(sentence, open)
  const common = { book, onListenOnce: () => listenOnce(openIndex), onEdit: edit, extra: whole }
  const uiFont = { fontFamily: fonts.ui, '--app-paper': role('surface'), '--app-ink': role('on-surface') } as const
  const previewDrag = useCallback(
    (nextRatio: number) => {
      const panelPx = Math.round(clampRatio(nextRatio, viewport.width) * viewport.width)
      stageRef.current?.style.setProperty('--panel', `${panelPx}px`)
    },
    [viewport.width],
  )
  return (
    <ResultPlace value={showSheet}>
      <Stage
        ref={stageRef}
        data-reader-stage=""
        data-immersive={immersive ? '' : undefined}
        data-beside={beside ? '' : undefined}
        data-playback={playing ? 'playing' : 'paused'}
        data-no-tap={sentenceAction === 'none' || undefined}
        data-testid={ids.reader.page}
        data-id={book.id}
        data-state={flow.whole ? 'ready' : 'opening'}
        data-layout={paged ? (layout.two ? 'two' : 'one') : 'scroll'}
        style={style}
      >
        <PageFrame data-paper={paper} style={{ ...paperStyle(paper), ...paperInk[paper] }} ref={frame} data-beside={paged && beside ? '' : undefined}>
          <Track ref={track} data-reader-track="" data-scroll={paged ? undefined : ''} data-testid={ids.reader.scroller} tabIndex={0} aria-label={t('reader:keyboard')} role="region" aria-keyshortcuts="J K Enter" {...text}>
            {withPlate && <Plate book={book} layout={layout} shown={overCover} guide={onPlate && !pop && !toasting} page={paged ? (flow.platePage ?? 0) : 0} />}
            {plate && !paged && !withPlate && <PlateRoom aria-hidden="true" />}
            {/* 正文的样式单独放一张表。右栏、菜单第一次打开时才加自己的样式，浏览器会把同一张表里对得上的元素全部重算，不该连正文的每个字也算进去（2026-12-26） */}
            <StyledEngineProvider injectFirst>
              <Flow {...shared} {...(withPlate && reserveTip ? { tip } : {})} runs={flow.runs} from={flow.from} to={flow.to} extra={flow.extra} measure={flow.measure} apart={flow.apart} tops={flow.tops} paged={paged} open={openIndex} word={marks?.[0] ?? null} until={marks?.[1] ?? null} />
            </StyledEngineProvider>
          </Track>
          {!paged && <ChapterPull track={track} chapter={chapter.id} previous={flow.from === 0 ? previous : undefined} next={flow.to >= flow.runs.length ? next : undefined} blocked={!chapter.blocks || isOpen || !!pop || !!selection || !!actions || !!correcting || !!lookingUp} />}
        </PageFrame>
        <div style={uiFont}>
          <Announce role="status" lang={book.lang.code}>
            {highlight && book.sentences[book.indexOf(highlight)]?.text}
          </Announce>
          {!chapter.done && <Preparing book={book} chapter={chapter} />}
          {actions && (
            <div style={{ display: 'contents', ...dialogColors }}>
              <SentenceActions book={book} target={actions} />
            </div>
          )}
          <div style={{ ...paperStyle(paper), display: 'contents' }}>
            <Header
              bar={bar}
              playing={playing}
              onBar={toggleBar}
              onPause={() => player.stop()}
              book={book}
              chapter={chapter}
              layout={layout}
              onPlate={overCover}
              calm={calm}
              page={pages.page}
              pages={pages.pages}
              percent={progress}
              first={atStart}
              last={atEnd}
              marked={canMark ? marked.length : null}
              onBack={back}
              onMark={mark}
              onTurn={position.turn}
            />
            {paged && !bottomSheet && !layout.tight && <PageEdges first={atStart} last={atEnd} onTurn={pages.turn} />}
            {!bottomSheet && hasFoot(layout) && <PageFoot page={pages.page} pages={pages.pages} first={atStart} last={atEnd} onTurn={pages.turn} />}
            <Leaving time={220}>
              {bar && (
                <PlayerBar entering={arrived.current} onCollapse={toggleBar} book={book} chapter={book.chapterAt(audioIndex) ?? chapter} layout={layout} at={audioIndex} playing={playing} quiet={sentenceAction === 'explain'} compact={!!keyboard && !side} onToggle={toggle} onPlay={(i) => player.playBook(book.id, i)} />
              )}
            </Leaving>
          </div>
          <div style={{ display: 'contents' }} inert={settingsOpen}>
            {sentence && mode === 'card' && <Dismiss data-testid={ids.reader.cardDismiss} aria-label={t('reader:collapse')} onClick={reader.close} onTouchStart={text.onTouchStart} onTouchMove={text.onTouchMove} onTouchEnd={text.onTouchEnd} onTouchCancel={text.onTouchCancel} />}
            <Leaving time={220} style={{ '--panel': `${layout.panel}px`, ...(layers.analysis ? paperStyle(paper) : {}) } as CSSProperties}>
              {sentence && (
                <Analysis book={book} s={sentence} auto={auto}>
                  {(ex) =>
                    mode === 'side' ? (
                      <SideAnalysis
                        entering={!paged && shut.current}
                        ratio={layout.panel / viewport.width}
                        {...common}
                        ex={ex}
                        {...chosen}
                        onStep={step}
                        onResize={previewDrag}
                        onResized={(r) => {
                          const committed = r === null ? UNSET : chosenRatio(clampRatio(r, viewport.width))
                          const finalPx = Math.round(sideRatio(committed, viewport.width) * viewport.width)
                          stageRef.current?.style.setProperty('--panel', `${finalPx}px`)
                          setSettings({ panelRatio: committed })
                        }}
                      />
                    ) : mode === 'peek' || mode === 'inline' ? (
                      <BriefAnalysis key={placement} {...common} ex={ex} inline={mode === 'inline'} track={track} onFallback={onFallback} />
                    ) : (
                      <SplitAnalysis {...common} ex={ex} card={mode === 'card'} {...chosen} height={viewport.height} typing={!!keyboard} onStep={step} />
                    )
                  }
                </Analysis>
              )}
            </Leaving>
          </div>
          <div style={{ display: 'contents', ...dialogColors }}>
            <Leaving>
              {selection && (
                <SelectionNote
                  book={book}
                  selection={selection}
                  onSentence={() => {
                    closeSelection()
                    reader.open(selection.id)
                  }}
                />
              )}
            </Leaving>
            <Leaving time={SHEET_LEAVE}>
              {pop === 'contents' || pop === 'bookmarks' ? (
                <Contents book={book} chapter={chapter} progress={progress} tall={!side} marking={pop === 'bookmarks'} bookmarks={bookmarks.all.length}>
                  <Bookmarks book={book} all={bookmarks.all} visible={marked} onGo={goTo} onRemove={(m) => bookmarks.remove([m])} />
                </Contents>
              ) : settingsOpen ? (
                <ReadingSettings
                  chapter={chapter}
                  fromSound={pop === 'audioSettings'}
                  compact={layout.width < COMPACT}
                  layers={layers}
                  onLayers={(next) => {
                    readerLayers.choose(next)
                    setLayers(next)
                  }}
                  paper={paper}
                  onPaper={choosePaper}
                  book={book}
                  tall={!side}
                  isPhone={phone}
                  fontSize={layout.fontSize}
                  sample={book.sentences[now]}
                />
              ) : pop === 'sound' ? (
                <SoundPanel onLeave={reader.quiet} book={book} chapter={chapter} tall={!side} onSettings={() => reader.show('audioSettings')} onCorrect={() => reader.correct(true)} />
              ) : pop === 'find' ? (
                <FindInBook
                  book={book}
                  tall={!side}
                  query={query}
                  onQuery={setQuery}
                  onGo={(id, word, source) => {
                    if (player.getState().playing) player.stop()
                    showTarget(id, word, source)
                    requestAnimationFrame(() => latest.current.show(book.indexOf(id)))
                  }}
                />
              ) : null}
            </Leaving>
            {correcting && book.recording && (
              <Correction
                key={book.recording.audio.id}
                book={book}
                at={correctAt ?? now}
                onClose={() => {
                  if (playing) player.stop()
                  reader.correct(false)
                }}
              />
            )}
            <SentenceMenu book={book} onListen={listen} onListenOnce={listenOnce} />
          </div>
        </div>
      </Stage>
      <LookupSheet book={book} open={lookingUp} onClose={() => reader.lookUp(false)} />
    </ResultPlace>
  )
}

const seen = new Set<string>()
function showTarget(id: string, word: number | null, source?: ReadTarget['source'], confirmed = true) {
  if (source === 'search' && useSettings.getState().searchResult === 'locate') reader.goTo(id, true)
  else reader.open(id, { word, confirmed, expanded: source !== 'search' && word !== null })
}
type ResumePoint = { at: string | null; chapter: string | null; picture: string | null }
let savedReader: ResumePoint | undefined
export function restoreReaderAfterUpdate(point: ResumePoint) {
  savedReader = point
}
function enterBook(book: Book, target: ReadTarget | null) {
  const saved = savedReader
  savedReader = undefined
  if (saved && !target && (!saved.at || book.indexOf(saved.at) >= 0)) {
    const picture = saved.chapter && saved.picture && book.chapters.some((c) => c.id === saved.chapter) ? { chapter: saved.chapter, block: saved.picture } : null
    reader.enter(saved.at, book.id, picture)
    return
  }
  const hit = book.ids[book.indexOf(target?.sentenceId)]
  const at = hit ?? book.ids[positionOf(getData(), book)]
  const picture = hit ? null : lastPictureOf(book.id, getData().records.progress.get(book.id)?.sentenceId ?? null)
  reader.enter(at ?? null, book.id, picture && book.chapters.some((c) => c.id === picture.chapter) ? picture : null)
  if (hit && target) {
    if (target.source === 'search' && player.getState().playing) player.stop()
    showTarget(hit, target.word ?? null, target.source, false)
  }
}
export function ReaderPage() {
  // 离开的那一下，焦点还在返回按钮上。拿走有焦点的东西时，浏览器会先把整章的样式重算一遍，所以先放开。
  // 要排在最前面：后面收拾颜色和提示的位置，会让整章的样式都要重算
  useLayoutEffect(
    () => () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    },
    [],
  )
  const { t } = useTranslation('reader')
  const { bookId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const go = useGo()
  const book = useData((s) => s.library.book(bookId))
  const known = useData((s) => bookId && s.records.books.get(bookId)?.title)
  // 打开书时停在哪里，要在画第一次之前就定好，不然会先闪一下扉页
  const entered = useRef<string | null>(null)
  if (book && entered.current !== book.id) {
    entered.current = book.id
    enterBook(book, location.state)
    seen.add(location.key)
  }
  // 上次查的收起来。要等这个画面画好以后：从查询画面过来时，那边还开着，画的时候改它会互相打断，5 秒才出得来
  const id = book?.id
  useLayoutEffect(() => {
    if (id) lookup.home()
  }, [id])
  // 已经在读这本书，又从别处点了其中一句。用过一次就清掉，刷新时回到读到的地方
  useEffect(() => {
    if (!location.state || !book) return
    if (!seen.has(location.key)) {
      enterBook(book, location.state)
      lookup.home()
    }
    void navigate(location.pathname, { replace: true, state: null })
  }, [location, navigate, book])
  const first = book && firstChapter(book)
  if (!first)
    return (
      <BlankBook
        testId={ids.reader.missing}
        icon="book"
        title={known ? t('missingBook', { title: known }) : t('missing')}
        action={
          <Button testId={ids.reader.missingBack} variant="accent" size="large" onClick={() => go(paths.shelf)}>
            {t('toShelf')}
          </Button>
        }
      >
        {t('missingText')}
      </BlankBook>
    )
  return <Reader key={book.id} book={book} first={first} />
}
