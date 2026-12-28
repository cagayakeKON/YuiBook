import type { DesktopAnswer, DesktopPlaying } from '@yuibook/shared/desktop'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { addFavorite, dataStore, getData, type Job, type ResultView, run, timelineOf, useSettings } from '../data/index.ts'
import { recoverNativeBackground } from '../engine/native/index.ts'
import { queue } from '../engine/queue/index.ts'
import { codeOf } from '../engine/send.ts'
import { attempt, background } from '../errors.ts'
import { whyNot } from '../features/explain/index.ts'
import { openJobs } from '../features/jobs/index.ts'
import { briefOf, lookup, quickLookup } from '../features/lookup/index.ts'
import { player, setGap, setLoop, setRate } from '../features/player/index.ts'
import { useChapterTitle } from '../i18n/chapter.ts'
import { paths, useGo } from '../navigation.ts'
import { desktop, isDesktop, onDesktop, reportPlaying, reportTheme, reportWork, showMediaSession } from '../platform/index.ts'

const quietly = { area: 'app', code: 'app.capability', level: 'warning', recovering: true } as const
type Name = ReturnType<typeof useChapterTitle>

/** 托盘、任务栏和小窗看到的播放状态。只读 player，不另外计时 */
function playingNow(chapterName: Name): DesktopPlaying | null {
  const { bookId, index, playing, bar, making, waiting } = player.getState()
  const book = getData().library.book(bookId)
  if (!book || !(bar || playing)) return null
  const { rate, loop, gap } = useSettings.getState()
  const sentence = book.sentences[index]
  const chapter = book.chapterAt(index)
  const { duration } = timelineOf(book)
  return {
    bookId: book.id,
    title: book.title.slice(0, 1000),
    chapter: chapter ? chapterName(chapter).slice(0, 1000) : '',
    sentence: (sentence?.text ?? '').slice(0, 8000),
    translation: (sentence?.translation ?? '').slice(0, 8000),
    playing,
    busy: making || waiting,
    position: Math.floor(Math.max(0, player.time())),
    duration: Math.floor(Math.max(0, duration)),
    rate,
    loop,
    gap,
    previous: index > 0,
    next: index < book.sentences.length - 1,
  }
}
/** 任务表的总数。每一项算一份，正在做的按做到哪里算 */
function workNow(jobs: Job[], title: string) {
  const active = jobs.filter((j) => j.state === 'running' || j.state === 'waiting')
  const count = (state: Job['state']) => jobs.filter((j) => j.state === state).length
  const done = active.reduce((n, j) => n + (j.total ? Math.min(1, j.done / j.total) : 0), 0)
  return { active: active.length, done: Math.round(done * 100), total: active.length * 100, failed: count('failed'), paused: count('paused'), title }
}
/** 画面底色写成 #rrggbb，窗口拉大时露出来的地方用它 */
function surface(): string {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
  if (!context) return '#fcf8ff'
  context.fillStyle = getComputedStyle(document.body).backgroundColor
  context.fillRect(0, 0, 1, 1)
  return `#${[...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

/** 桌面版的菜单、托盘、任务栏、通知、小窗和快捷查询接到应用上。它们都不自己做事，只发指令 */
export function useDesktop(): void {
  const { t } = useTranslation('explain')
  const go = useGo()
  const chapterName = useChapterTitle()
  const { pathname } = useLocation()
  const theme = useSettings((s) => s.theme)
  const color = useSettings((s) => s.themeColor)
  const latest = useRef({ t, go, chapterName, pathname })
  useEffect(() => {
    latest.current = { t, go, chapterName, pathname }
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: 换主题、主题色和画面以后，底色要重新量
  useEffect(() => {
    if (!isDesktop()) return
    const dark = matchMedia('(prefers-color-scheme: dark)')
    let timer: ReturnType<typeof setTimeout> | undefined
    const tell = () => {
      clearTimeout(timer)
      timer = setTimeout(() => reportTheme({ mode: theme, background: surface() }), 400)
    }
    tell()
    dark.addEventListener('change', tell)
    return () => {
      clearTimeout(timer)
      dark.removeEventListener('change', tell)
    }
  }, [theme, color, pathname])

  useEffect(() => {
    const bridge = desktop()
    if (!bridge) return
    let named = ''
    const tellPlaying = () => {
      const now = playingNow(latest.current.chapterName)
      reportPlaying(now)
      // 系统的媒体控制写书名和章名。跟读停顿的那一会儿也算在播放
      const next = now ? [now.title, now.chapter, now.playing].join('\n') : ''
      if (next === named) return
      named = next
      showMediaSession(now && { title: now.title, artist: now.chapter, image: '' }, now?.playing === true)
    }
    let title = ''
    const tellWork = () => reportWork(workNow(Object.values(queue.jobs.getState()), title))
    /** 最近查好的一条。只留一条，换了账号页面会重开，自然就没有了 */
    let asked: { id: string; view: ResultView | null } | null = null
    const answer = (id: string, state: DesktopAnswer['state'], part: Partial<DesktopAnswer> = {}) => background(() => bridge.lookupShow({ id, state, title: '', lines: [], favorite: null, problem: '', ...part }), quietly)
    const saved = (view: ResultView) => getData().records.favorites.has(view.draft.id)
    const shown = (view: ResultView) => ({ title: view.query.slice(0, 4000), lines: briefOf(view).map((line) => line.slice(0, 8000)), favorite: saved(view) })
    const off = [
      player.subscribe(tellPlaying),
      useSettings.subscribe(tellPlaying),
      dataStore.subscribe(tellPlaying),
      queue.jobs.subscribe((jobs, old) => {
        for (const job of Object.values(jobs)) {
          const before = old[job.id]?.state
          if (before && before !== job.state && ['done', 'failed', 'paused'].includes(job.state)) title = getData().library.book(job.bookId)?.title.slice(0, 1000) ?? ''
        }
        tellWork()
      }),
      onDesktop('command', ({ name, value }) => {
        const { bookId } = player.getState()
        if (name === 'play') player.resume()
        else if (name === 'pause') player.stop()
        else if (name === 'toggle') player.toggle()
        else if (name === 'previous') player.step(-1)
        else if (name === 'next') player.step(1)
        else if (name === 'stop') player.dismiss()
        else if (name === 'rate' && value) setRate(value)
        else if (name === 'loop') setLoop(value === 1)
        else if (name === 'gap') setGap(value === 1)
        else if (name === 'show' && bookId) latest.current.go(paths.read(bookId), { book: bookId })
      }),
      onDesktop('go', ({ to }) => (to === 'jobs' ? openJobs() : latest.current.go(paths[to]))),
      // 睡醒、后台进程重开以后，先把已经做完的收回来
      onDesktop('resume', () => void background(() => recoverNativeBackground(), { ...quietly, area: 'jobs' })),
      onDesktop('lookup', () => {
        void background(async () => {
          const draft = await bridge.lookupTake()
          if (!draft) return
          const id = crypto.randomUUID()
          asked = { id, view: null }
          await answer(id, 'asking')
          const found = await attempt(
            () => quickLookup(draft.kind === 'text' ? { text: draft.text } : { image: new Blob([draft.bytes as Uint8Array<ArrayBuffer>], { type: draft.type }) }),
            (error) => ({ area: 'lookup', level: 'warning', code: codeOf(error) }),
          )
          // 又查了别的，这一条照样存着，只是不显示
          if (asked?.id !== id) return
          if (!found.ok) return void (await answer(id, 'failed', { problem: whyNot(codeOf(found.error), latest.current.t) }))
          asked = { id, view: found.value }
          await answer(id, 'done', shown(found.value))
        }, quietly)
      }),
      onDesktop('lookupFavorite', ({ id }) => {
        const view = asked?.id === id ? asked.view : null
        if (!view) return
        if (!saved(view)) run(addFavorite(view.draft))
        void answer(id, 'done', shown(view))
      }),
      onDesktop('lookupOpen', ({ id }) => {
        const view = asked?.id === id ? asked.view : null
        if (view) lookup.open(view.ref, { direct: true, from: latest.current.pathname })
        latest.current.go(paths.lookup)
      }),
    ]
    // 位置一秒说一次。停着的时候没有变化，不会发出去
    const timer = setInterval(() => player.getState().playing && tellPlaying(), 1000)
    tellPlaying()
    tellWork()
    void background(() => bridge.ready(), quietly)
    return () => {
      clearInterval(timer)
      for (const stop of off) stop()
    }
  }, [])
}
