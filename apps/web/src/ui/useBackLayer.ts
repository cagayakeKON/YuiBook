import { useEffect, useRef } from 'react'

/**
 * 按返回（浏览器的按钮、安卓的手势）先关最上面的一层，都关了才离开这个画面。
 *
 * 每开一层，就在浏览记录里多放一格，地址不变。按返回退掉一格，关掉一层。
 * 用画面上的按钮关掉时，那一格先留着：马上又去别的画面的话，退一格会把刚去的那一步冲掉。
 * 留下的空格，下次开一层时接着用；按返回碰到空格就再退一格，用户感觉不到。
 */
interface Layer {
  /** 关掉自己最上面的一层 */
  close(): void
}
const layers: Layer[] = []
interface Place {
  /** 路由给每一格编的号。多放的格子和原来那一格同号 */
  idx: unknown
  /** 这一格上开到第几层 */
  depth: number
}
const read = (): Place => ({ idx: history.state?.idx, depth: Number(history.state?.layers ?? 0) })
let here: Place = { idx: undefined, depth: 0 }

function returned(e: PopStateEvent) {
  const from = here
  here = read()
  if (here.idx !== from.idx) return
  // 地址没有变，路由不用知道，不然它会当成换了画面，再放一次过场
  e.stopImmediatePropagation()
  // 按的是前进
  if (here.depth > from.depth) return
  if (layers.length && layers.length > here.depth) while (layers.length > here.depth) layers.pop()?.close()
  // 空格子，接着退
  else history.back()
}
// 一定要赶在路由前面登记：路由先处理的话，这里就分不清是换了画面，还是碰到了空格子
if (typeof addEventListener === 'function') addEventListener('popstate', returned, true)
/** 路由每换一次地址，就告诉这里一声。路由开始以后也要叫一次 */
export function placeChanged(): void {
  sync()
  // 路由有时先通知、再记进浏览记录，等它记好再看一次
  queueMicrotask(sync)
}
const sync = () => {
  const now = read()
  if (now.idx !== here.idx) here = now
}
function enter(layer: Layer) {
  sync()
  layers.push(layer)
  if (here.depth >= layers.length) return
  here = { idx: here.idx, depth: layers.length }
  history.pushState({ ...history.state, layers: here.depth }, '')
}
const leave = (layer: Layer) => {
  const at = layers.indexOf(layer)
  if (at >= 0) layers.splice(at, 1)
}

/** 开着几层。按一次返回，叫一次 close */
export function useBackLayers(count: number, close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  const mine = useRef<Layer[]>([])
  useEffect(() => {
    const own = mine.current
    // 按返回关掉的，已经不在 layers 里了
    mine.current = own.filter((l) => layers.includes(l))
    while (mine.current.length > count) leave(mine.current.pop() as Layer)
    while (mine.current.length < count) {
      const layer = { close: () => latest.current() }
      mine.current.push(layer)
      enter(layer)
    }
  }, [count])
  useEffect(
    () => () => {
      for (const l of mine.current) leave(l)
      mine.current = []
    },
    [],
  )
}
export const useBackLayer = (open: boolean, close: () => void): void => useBackLayers(open ? 1 : 0, close)
