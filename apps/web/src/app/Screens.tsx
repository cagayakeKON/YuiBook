import { styled } from '@mui/material/styles'
import { Activity, type ContextType, memo, type ReactElement, type RefObject, useCallback, useContext, useEffect, useInsertionEffect, useLayoutEffect, useRef, useState } from 'react'
import { UNSAFE_LocationContext as LocationContext, useOutlet } from 'react-router'
import { isReading, paths, useMoving } from '../navigation.ts'
import { afterFrame, arrive, refocus, type Scene, stage, uncover } from '../passage.ts'
import { scarceMemory } from '../platform/index.ts'
import { role } from '../theme/index.ts'

/** 外壳和阅读画面各占一整块，叠在一起。各自算各自的层次，谁里面的东西都不会露到另一个上面 */
const Screen = styled('div')({ position: 'absolute', inset: 0, isolation: 'isolate', '&[data-over]': { zIndex: 1 }, '&[data-away]': { visibility: 'hidden', '& *, & *::before, & *::after': { animationPlayState: 'paused !important' } }, '&[data-closed]': { clipPath: 'inset(100%)' } })
/** 过场时盖在两个画面上的一张底，和纸一样的颜色。盖着的时候点不到下面，开始揭开就点得到 */
const Sheet = styled('div')({ position: 'absolute', inset: 0, zIndex: 2, background: role('surface'), '&:not([data-passing])': { display: 'none' }, '&[data-passing=""]': { pointerEvents: 'none' } })

interface Shown {
  scene: Scene
  /** 第几次换过来的。每进一次书都是新的一份 */
  turn: number
  outlet: ReactElement | null
  at: ContextType<typeof LocationContext>
}
/** 留着的书架最多有这么多个元素。书多得超过了就不留，回来时重新画 */
const ROOMY = 6000
/** 合上的书最多等这么久就收走 */
const LINGER = 1000

/** 不忙的时候再做，最多等 200 毫秒。iPad 上没有 requestIdleCallback，就等画完这一帧 */
function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(work, { timeout: 200 })
    return () => cancelIdleCallback(id)
  }
  return afterFrame(work)
}
/** 一章的字一份一份收走，都收完了再拆。一下子拆，WebKit 上要停 80 毫秒 */
function takeDown(el: HTMLElement, done: () => void): () => void {
  const parts = [...el.querySelectorAll<HTMLElement>('[data-run], [data-measure-run]')]
  const until = performance.now() + LINGER
  const step = () => {
    const part = performance.now() < until ? parts.pop() : undefined
    if (!part) return done()
    part.style.display = 'none'
    cancel = whenIdle(step)
  }
  let cancel = whenIdle(step)
  return () => cancel()
}

/** 进来时放一次的动画。从藏着变成看得见，浏览器会把它们重放一遍；刚才已经看过了，直接停在最后 */
function skipEntrances(el: HTMLElement) {
  for (const a of el.getAnimations({ subtree: true })) if (a instanceof CSSAnimation && a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish()
}

/**
 * 一个画面。藏着的时候拿到的东西一样都没有变，React 就不会重画它。
 */
const Room = memo(function Room({ name, outlet, at, boxes }: Pick<Shown, 'outlet' | 'at'> & { name: Scene; boxes: RefObject<Partial<Record<Scene, HTMLElement>>> }) {
  const keep = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return
      boxes.current[name] = el
      stage(name, el)
    },
    [name, boxes],
  )
  return (
    <LocationContext.Provider value={at}>
      <Screen ref={keep}>{outlet}</Screen>
    </LocationContext.Provider>
  )
})
const sheet = (el: HTMLElement | null) => stage('sheet', el)
/** 排在两个画面后面：前面刚藏好，还没有人量过排版，过场要用的那一个马上露出来 */
function Uncover({ scene, turn }: { scene: Scene; turn: number }) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每换一次画面做一次
  useInsertionEffect(() => uncover(scene), [scene, turn])
  return null
}

/**
 * 路由的画面。进书时书架不拆掉，藏起来停住：不画、不听数据、收不到键盘；回来时接着用，数据在画到屏幕上之前补成最新的。
 * 只留书架一个。直接从链接打开、应用到过后台、内存小、书太多时没有留着的，就照常重新画。
 * 离开书时，阅读画面的收尾（存进度、停任务）马上做完，几千个元素等过场放完再拆。
 */
export function Screens() {
  const outlet = useOutlet()
  const at = useContext(LocationContext)
  const moving = useMoving()
  const scene: Scene = isReading(at.location.pathname) ? 'read' : 'shell'
  const last = useRef<Shown | null>(null)
  const [state, setState] = useState<{ scene: Scene; turn: number; old: Shown | null }>({ scene, turn: 0, old: null })
  let { turn, old } = state
  if (state.scene !== scene) {
    turn = state.turn + 1
    old = last.current
    setState({ scene, turn, old })
  }
  const live: Shown = { scene, turn, outlet, at }

  const boxes = useRef<Partial<Record<Scene, HTMLElement>>>({})
  const [returned, setReturned] = useState(0)
  useLayoutEffect(() => {
    last.current = live
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在换画面时做一次
  useLayoutEffect(() => {
    if (scene === 'read') {
      arrive('read')
      return
    }
    // 再画一次：藏着时没有听的数据，先全部补上，再让人看见
    setReturned(turn)
  }, [turn])
  useLayoutEffect(() => {
    if (!returned) return
    // 换过来的（turn 不是 0），一定是从书里回来的。换成刚读的那一本以后再停，它也不用升起来
    if (boxes.current.shell) skipEntrances(boxes.current.shell)
    arrive('shell')
    refocus()
  }, [returned])

  // 藏着的那一个留多久
  useEffect(() => {
    if (!old || moving) return
    const drop = () => {
      setState((s) => (s.old === old ? { ...s, old: null } : s))
    }
    const el = boxes.current[old.scene]
    if (old.scene === 'shell' && old.at.location.pathname === paths.shelf && !scarceMemory() && (el?.getElementsByTagName('*').length ?? 0) <= ROOMY) {
      // 到了后台，系统会先收走占内存多的网页
      const away = () => document.hidden && drop()
      document.addEventListener('visibilitychange', away)
      return () => document.removeEventListener('visibilitychange', away)
    }
    return old.scene === 'read' && el ? takeDown(el, drop) : whenIdle(drop)
  }, [old, moving])
  // 真的拆掉了的，不能再拿着它的元素
  useEffect(() => {
    if (old) return
    const gone = scene === 'read' ? 'shell' : 'read'
    delete boxes.current[gone]
    stage(gone, null)
  }, [old, scene])

  const both = (['shell', 'read'] as const).map((name) => {
    const it = name === scene ? live : old?.scene === name ? old : null
    return (
      it && (
        <Activity key={name === 'read' ? `read-${it.turn}` : name} mode={it === live ? 'visible' : 'hidden'}>
          <Room name={name} outlet={it.outlet} at={it.at} boxes={boxes} />
        </Activity>
      )
    )
  })
  return (
    <>
      {both}
      <Sheet ref={sheet} data-passage-sheet="" />
      <Uncover scene={scene} turn={turn} />
    </>
  )
}
