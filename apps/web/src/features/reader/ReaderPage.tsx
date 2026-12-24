import { styled } from '@mui/material/styles'
import { type CSSProperties, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router'
import { type Book, bodyOf, type Chapter, cloud, dataStore, firstChapter, getData, loadAround, positionOf, setSettings, useData, useSettings } from '../../data/index.ts'
import { follow, useSync } from '../../data/sync/index.ts'
import { editSentenceDialog } from '../../dialogs.tsx'
import { barHasRate, canPage, clampRatio, computeLayout, isBarFull, isSide } from '../../engine/layout.ts'
import { background } from '../../errors.ts'
import { paths, type ReadTarget, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { bookFont, fonts, motion, role, SAFE_BOTTOM, visuallyHidden } from '../../theme/index.ts'
import { BlankBook, Button, Leaving, toast, useBackLayers, usePageColors, useToastLift, useToastPlace } from '../../ui/index.ts'
import { useAutoAsk } from '../explain/index.ts'
import { LookupSheet, lookup, ResultPlace } from '../lookup/index.ts'
import { player } from '../player/index.ts'
import { PrepareLink } from '../prepare/index.ts'
import { Correction, SoundPanel, useCorrectionRequest } from '../sound/index.ts'
import { Analysis } from './Analysis.tsx'
import { Bookmarks } from './Bookmarks.tsx'
import { Contents, Preparing } from './Contents.tsx'
import { FindInBook } from './FindInBook.tsx'
import { Flow } from './Flow.tsx'
import { Header, hasFoot, PageEdges, PageFoot } from './Header.tsx'
import { InlineAnalysis } from './InlineAnalysis.tsx'
import { releaseImages } from './images.ts'
import { useNear } from './near.ts'
import { useOpening } from './opening.ts'
import { Plate } from './Plate.tsx'
import { PlayerBar } from './PlayerBar.tsx'
import { percentShown } from './percent.ts'
import { ReadingSettings } from './ReadingSettings.tsx'
import { clearSelection, closeSelection, SelectionNote } from './SelectionNote.tsx'
import { SentenceMenu } from './SentenceMenu.tsx'
import { reader, useReader } from './store.ts'
import { useBookmarks, useMarked } from './useBookmarks.ts'
import { useElsewhere } from './useElsewhere.ts'
import { type Position, usePages } from './usePages.ts'
import { useEnded, useFollow, useProgress, useReadingInput } from './useReading.ts'
import { useScroll } from './useScroll.ts'
import { useFontsVersion, useKeyboardInset, useViewport } from './useViewport.ts'

/** 翻页时一章的字排成很宽的一条。用 clip 而不是 hidden：hidden 只是看不见，选字、按 Tab 时浏览器还是会把整个画面往左滚 */
const Stage = styled('main')({ position: 'fixed', inset: 0, overflow: 'clip', background: role('surface'), color: role('on-surface') })
const Announce = styled('span')(visuallyHidden)
/** 开着解析时，后面几页排在解析的底下。解析的右边离窗口有 12px，字会从那里露出来，所以只画到解析的右边 */
const PageFrame = styled('div')({ position: 'absolute', inset: 0, '&[data-beside]': { right: 12, overflow: 'clip' } })
const Track = styled('div')({
  position: 'absolute',
  inset: 0,
  transition: `transform .32s ${motion.page}`,
  '&[data-still]': { transition: 'none' },
  '&:focus-visible': { outline: 'none' },
  '&[data-scroll]': { right: 'var(--panel)', overflow: 'hidden auto', overflowAnchor: 'none', scrollbarWidth: 'none', transition: 'none' },
  '&[data-sheet]': { zIndex: 1, background: role('surface') },
})

function Reader({ book, first }: { book: Book; first: Chapter }) {
  const { t } = useTranslation(['common', 'sound', 'reader'])
  const go = useGo()
  const shown = useReader((s) => s.chapter)
  const chapter = book.chapters.find((c) => c.id === shown) ?? first
  const previous = book.chapters[chapter.index - 1]
  const next = book.chapters[chapter.index + 1]
  /** 扉页放在正文第一章的前面 */
  const plate = chapter === first
  const viewport = useViewport()
  const loaded = useFontsVersion()
  const { zoom, ruby, bookFace, wideTurning, tallTurning, tap, learnedTap } = useSettings()
  const [query, setQuery] = useState('')
  const panelRatio = useSettings((s) => s.panelRatio)
  const [ratio, setRatio] = useState(panelRatio)
  useEffect(() => setRatio(panelRatio), [panelRatio])
  const open = useReader((s) => s.open)
  const highlight = useReader((s) => s.highlight)
  const auto = useAutoAsk(
    useReader((s) => s.openTurn),
    book,
  )
  const pop = useReader((s) => s.pop)
  const selection = useReader((s) => s.selection)
  const correcting = useReader((s) => s.correcting)
  const correctAt = useReader((s) => s.correctAt)
  useCorrectionRequest(book.id, reader.correct)
  const lookingUp = useReader((s) => s.lookingUp)
  const at = book.indexOf(useReader((s) => s.at))
  const ended = useReader((s) => s.ended)
  const openIndex = open ? book.indexOf(open.id) : -1
  const isOpen = openIndex >= 0
  const side = isSide(viewport.width, viewport.height)
  const keyboard = useKeyboardInset(viewport.height)
  const paged = (side ? wideTurning : tallTurning) === 'pages' && canPage(viewport.width, viewport.height)
  const beside = isOpen && side
  const layout = useMemo(() => computeLayout({ ...viewport, open: beside, paged, zoom, ruby: book.lang.readingAbove && ruby, ratio: clampRatio(ratio, viewport.width) }), [viewport, beside, paged, zoom, ruby, ratio, book.lang])
  const track = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  /** 眼前的那一层 */
  const front = useMemo<RefObject<HTMLDivElement | null>>(
    () => ({
      get current() {
        return sheet.current ?? track.current
      },
    }),
    [],
  )
  // 竖屏的解析在原句处展开，一页放不下。所以翻页时点开一句，就在上面盖一层能往下滚的，收起来还是原来那一页
  const near = useNear(sheet, chapter, openIndex, paged && !side && isOpen)
  const tip = !learnedTap && !isOpen && !!book.record.sample && plate && !!book.sentences[first.from]?.translation
  // 提示消失时不把正文往上提。下次进书不再占这一行，排版也不能复用有提示时记下的那一页。
  const [reserveTip, setReserveTip] = useState(tip)
  if (tip && !reserveTip) setReserveTip(true)
  const shape = `${bookFace}/${ruby}${plate && reserveTip ? '/tip' : ''}`
  const slice = useOpening({ track, book: book.id, chapter, at: () => book.indexOf(useReader.getState().at), paged, layout, style: shape })
  /** 眼前的那一层从第几块画起。前面补上以后，要重新找位置 */
  const from = near ? near.from : (slice?.from ?? 0)
  // 换字体以后行长会变
  const version = `${loaded}/${shape}`
  const pages = usePages({ track, book, chapter, previous, next, plate, layout, version, style: shape, slice })
  const scroll = useScroll({ track: front, book, chapter, previous, next, plate: plate && !from, layout, keyboard, active: !paged || near !== null, version: `${version}/${from}` })
  /** 点开着一句时翻页：先收起来，再从那一页翻 */
  const turnFromOpen = (delta: number) => {
    reader.close()
    pages.turn(delta)
  }
  const position: Position = !paged ? scroll : near ? { ...scroll, turn: turnFromOpen } : pages
  // 下面的那一页跟着换，收起来时才在对的地方
  const turnBelow = useRef(pages.show)
  turnBelow.current = pages.show
  const covered = near !== null
  useEffect(() => {
    if (covered) turnBelow.current(openIndex)
  }, [covered, openIndex])
  usePageColors(book.record.look)
  // 两页时放在书眉中间空着的地方，开着解析时放在解析的底边，都不盖正文
  useToastPlace(!side ? 'reader' : layout.panel ? 'reader-panel' : layout.two ? 'reader-top' : 'reader', layout.panel ? viewport.width - layout.panel / 2 : undefined)
  // 不盖住下面那一行翻页的按钮
  useToastLift(!covered && hasFoot(layout))
  useProgress(book)
  const { on, playing, aside, reading } = useFollow(book, side, position)
  // 正在读印在插图里的字这类原文没有的内容：没有句子可以标，说一声
  useEffect(() => {
    if (aside) toast(t('sound:aside'))
  }, [aside, t])
  const now = playing ? reading : at < 0 ? chapter.from : at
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
  useEffect(() => releaseImages, [])

  const toggle = () => (playing ? player.stop() : player.playBook(book.id, position.visible()))
  const overCover = plate && (paged && !covered ? pages.page === 0 : scroll.atTop && !from)
  const onPlate = overCover && at < 0 && !playing
  const progress = percentShown(book, now, { onPlate, ended })
  const calm = scroll.calm && !playing && !keyboard
  const bookmarks = useBookmarks(book)
  // 停在扉页上，就算在正文的开头
  const inView = (index: number) => position.inView(index) || (onPlate && index === chapter.from)
  const marked = useMarked(bookmarks.all, inView, [at, openIndex, covered, onPlate, layout, version, chapter.blocks, slice, pages.page, pages.pages, scroll.offset, calm, keyboard])
  // 只有图的一章，没有句子可以夹
  const canMark = !!chapter.blocks && chapter.count > 0
  const mark = () => {
    if (!canMark) return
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
  /** 只画了后面的一部分时没有扉页 */
  const withPlate = plate && !(paged ? slice?.skipped : slice?.from)
  const atEnd = pages.pages !== null && pages.page === pages.pages - 1 && !next
  const back = () => {
    const el = withPlate ? (track.current?.firstElementChild as HTMLElement | null) : null
    const r = el?.getBoundingClientRect()
    go(paths.shelf, { morph: true, from: r && r.right > 40 && r.bottom > 40 ? el : null })
  }
  // 短文的末句可能只是解释下方的下文。当前明确点开的句子或定位命中仍在眼前时，以它为准。
  const end = bodyOf(book).to - 1
  const [seenEnd, setSeenEnd] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面变了才重新量
  useLayoutEffect(() => {
    const here = end >= chapter.from && end < chapter.from + chapter.count && !!chapter.blocks
    const selected = openIndex >= 0 ? openIndex : book.indexOf(highlight)
    const focused = selected >= 0 && selected !== end && position.inView(selected)
    setSeenEnd(!onPlate && here && (playing ? reading === end : !focused && position.passed(end)))
  }, [end, at, playing, reading, openIndex, highlight, covered, layout, version, chapter, slice, pages.page, pages.pages, scroll.offset, calm, keyboard, onPlate])
  useEnded(seenEnd)
  /** 关掉最上面的一层 */
  const closeTop = () => {
    const s = useReader.getState()
    if (s.correcting) reader.correct(false)
    else if (s.pop || s.selection) closeSelection()
    else reader.close()
  }
  useBackLayers((correcting ? 1 : 0) + (pop || selection ? 1 : 0) + (isOpen ? 1 : 0), closeTop)
  const { text } = useReadingInput({
    track: front,
    book,
    paged: paged && !covered,
    swipes: paged,
    position,
    drag: paged && !covered ? pages : null,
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

  const style = {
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
  const shared = { book, chapter, previous, next, plate, ruby, on, highlight }
  const whole = <PrepareLink book={book} chapter={chapter} />
  const inline = sentence && !side ? <InlineAnalysis key={sentence.id} book={book} auto={auto} s={sentence} word={open?.word ?? null} onListen={() => listen(openIndex)} onListenOnce={() => listenOnce(openIndex)} onEdit={edit} extra={whole} onGrow={scroll.reveal} onShift={scroll.shift} /> : null
  const uiFont = { fontFamily: fonts.ui } as const
  return (
    <ResultPlace value={showSheet}>
      <Stage data-reader-stage="" data-testid={ids.reader.page} data-id={book.id} data-state={slice ? 'opening' : 'ready'} data-layout={paged && !covered ? (layout.two ? 'two' : 'one') : 'scroll'} style={style}>
        <PageFrame data-beside={paged && beside ? '' : undefined}>
          <Track ref={track} data-reader-track="" data-scroll={paged ? undefined : ''} data-testid={ids.reader.scroller} tabIndex={covered ? -1 : 0} aria-label={t('reader:keyboard')} role="region" aria-keyshortcuts="J K Enter" inert={covered} {...text}>
            {withPlate && <Plate book={book} layout={layout} guide={onPlate && !covered && !pop} />}
            <Flow {...shared} {...(withPlate && reserveTip ? { tip } : {})} {...(slice ? { from: slice.from, to: slice.to, start: slice.start } : {})} paged={paged} open={covered ? -1 : openIndex} word={covered ? null : (open?.word ?? null)} inline={covered ? null : inline} />
          </Track>
        </PageFrame>
        {near && (
          <Track ref={sheet} data-reader-track="" data-scroll="" data-sheet="" data-testid={ids.reader.scroller} tabIndex={0} aria-label={t('reader:keyboard')} role="region" aria-keyshortcuts="J K Enter" {...text}>
            {plate && near.from === 0 && <Plate book={book} layout={{ ...layout, paged: false }} />}
            <Flow {...shared} paged={false} from={near.from} to={near.to} open={openIndex} word={open?.word ?? null} inline={inline} />
          </Track>
        )}
        <div style={uiFont}>
          <Announce role="status" lang={book.lang.code}>
            {highlight && book.sentences[book.indexOf(highlight)]?.text}
          </Announce>
          {!chapter.done && <Preparing book={book} chapter={chapter} />}
          <Header book={book} chapter={chapter} layout={layout} onPlate={overCover} calm={calm} page={pages.page} pages={pages.pages} percent={progress} hasPrevious={!!previous} hasNext={!!next} marked={canMark ? marked.length : null} onBack={back} onMark={mark} onTurn={position.turn} />
          {paged && !covered && !layout.tight && <PageEdges first={pages.page === 0 && !previous} last={atEnd} onTurn={pages.turn} />}
          {!covered && hasFoot(layout) && <PageFoot page={pages.page} pages={pages.pages} first={pages.page === 0 && !previous} last={atEnd} onTurn={pages.turn} />}
          <PlayerBar book={book} chapter={chapter} layout={layout} at={now} playing={playing} calm={calm} quiet={tap === 'quiet'} compact={!!keyboard && !side} onToggle={toggle} onPlay={(i) => player.playBook(book.id, i)} />
          <Leaving time={200} style={{ '--panel': `${layout.panel}px` } as CSSProperties}>
            {side && sentence && (
              <Analysis
                ratio={layout.panel / viewport.width}
                book={book}
                auto={auto}
                s={sentence}
                word={open?.word ?? null}
                onListen={() => listen(openIndex)}
                onListenOnce={() => listenOnce(openIndex)}
                onEdit={edit}
                extra={whole}
                onResize={setRatio}
                onResized={(r) => {
                  const next = clampRatio(r, viewport.width)
                  setRatio(next)
                  setSettings({ panelRatio: next })
                }}
              />
            )}
          </Leaving>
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
          <Leaving>
            {pop === 'contents' || pop === 'bookmarks' ? (
              <Contents book={book} chapter={chapter} progress={progress} tall={!side} marking={pop === 'bookmarks'} bookmarks={bookmarks.all.length}>
                <Bookmarks book={book} all={bookmarks.all} visible={marked} onGo={goTo} onRemove={(m) => bookmarks.remove([m])} />
              </Contents>
            ) : pop === 'settings' ? (
              <ReadingSettings lang={book.lang} tall={!side} fontSize={layout.fontSize} sample={book.sentences[now]?.text || book.title} />
            ) : pop === 'sound' ? (
              <SoundPanel onLeave={reader.quiet} book={book} chapter={chapter} tall={!side} brief={isBarFull(layout)} rateOnBar={barHasRate(layout)} onCorrect={() => reader.correct(true)} />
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
      </Stage>
      <LookupSheet book={book} open={lookingUp} onClose={() => reader.lookUp(false)} />
    </ResultPlace>
  )
}

const seen = new Set<string>()
function showTarget(id: string, word: number | null, source?: ReadTarget['source']) {
  if (source === 'search' && useSettings.getState().searchResult === 'locate') reader.goTo(id, true)
  else reader.open(id, word)
}
function enterBook(book: Book, target: ReadTarget | null) {
  const hit = book.ids[book.indexOf(target?.sentenceId)]
  const at = hit ?? book.ids[positionOf(getData(), book)]
  reader.enter(at ?? null)
  if (hit && target) {
    if (target.source === 'search' && player.getState().playing) player.stop()
    showTarget(hit, target.word ?? null, target.source)
  }
  if (target?.sound) reader.toggle('sound')
}
export function ReaderPage() {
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
