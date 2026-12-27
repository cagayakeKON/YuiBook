import { create } from 'zustand'
import { prefersReducedMotion } from './platform/index.ts'

/**
 * 返回书架时用纸色的底盖住换画面的过程，扉页缩回封面。浏览器前进时也可以单独用底淡入。
 * 从书架点开书走 navigation.ts 的原生过场，不先盖底，也不另外复制封面。
 */
export type Scene = 'shell' | 'read'
interface Box {
  x: number
  y: number
  width: number
  height: number
}
interface Copy {
  /** 套在外面的一层，宽度和原来所在的画面一样，里面按画面宽度变的样式才对得上 */
  room: HTMLElement
  layer: HTMLElement
  width: number
  height: number
}
interface Passage {
  way: 'in' | 'out'
  at: number
  /** 新画面放进来了 */
  arrived: boolean
  /** 底正在揭开 */
  open: boolean
  /** 飞着的那一张 */
  ghost: HTMLElement | null
  /** 出来时眼前的扉页，和它照原样画的一份 */
  plate: { el: HTMLElement; book: string; from: Box; copy: Copy } | null
  moves: Animation[]
  /** 还没有放完的有几个 */
  left: number
  /** 底盖满时要做的 */
  hidden: (() => void)[]
  /** 都放完了要做的 */
  after: (() => void)[]
  lost?: ReturnType<typeof setTimeout>
}

/** 底盖上去、揭开各用多久 */
const COVER = 100
const FADE = 240
/** 第一帧就盖上这么多：接着主线程可能要忙一会儿，先让人看出点到了 */
const HINT = 0.2
const FLY = 380
const GONE = 140
const ARRIVE = 120
/** 这么久还没有换到新画面、换好以后还没有放完，就直接收起来。后台排整章在等它，不能一直占着 */
const LOST = 5000
/** 一开始就看得出在动，后面慢慢停 */
const SOON = 'cubic-bezier(.2,0,0,1)'
const STEPS = 24

/** 过场还在放。阅读画面用它把后台的事先停下 */
export const usePassage = create(() => ({ on: false, opening: false }))
const scenes: Partial<Record<Scene | 'sheet', HTMLElement>> = {}
let shown: Scene | null = null
let current: Passage | null = null
/** 进书以前焦点在哪里 */
let focused: HTMLElement | null = null
/** 回到书架，焦点放回原来的地方。输入框除外：一放回去，屏幕键盘就跳出来 */
export function refocus(): void {
  const el = focused
  focused = null
  if (el?.isConnected && document.activeElement === document.body && !el.matches('input, textarea')) el.focus({ preventScroll: true })
}

/** 两个画面各占一块，离开以后还留着的也在；sheet 是中间那张底。el 是 null 就是真的拿走了 */
export function stage(scene: Scene | 'sheet', el: HTMLElement | null): void {
  if (el) scenes[scene] = el
  else delete scenes[scene]
}
const animated = () => typeof Element.prototype.animate === 'function' && !prefersReducedMotion() && !document.hidden
/** 大半在屏幕里才算看得见。从看不见的地方飞出来、飞过去，只会让人觉得画面在晃 */
export const inSight = (el: HTMLElement): boolean => {
  const r = el.getBoundingClientRect()
  const [wide, tall] = [Math.min(r.right, innerWidth) - Math.max(r.left, 0), Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)]
  return r.width > 0 && wide > r.width / 2 && tall > r.height / 2
}
/** 画面上这本书的封面。封面自己用 data-morph 写着是哪一本 */
export const coverOf = (book: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>(`[data-morph="${CSS.escape(book)}"]`)].find(inSight)
/** 哪一个在上面。底永远盖着两个 */
const raise = (top: Scene | null) => {
  for (const name of ['shell', 'read'] as const) scenes[name]?.toggleAttribute('data-over', name === top)
}

/** 先快后慢的一条曲线，和 cubic-bezier(.3,0,.1,1) 一样。大小和里面的画要按同一个进度变，所以自己算 */
export function eased(t: number): number {
  if (t <= 0 || t >= 1) return Math.min(1, Math.max(0, t))
  const at = (s: number, a: number, b: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  let [low, high] = [0, 1]
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2
    if (at(mid, 0.3, 0.1) < t) low = mid
    else high = mid
  }
  return at((low + high) / 2, 0, 1)
}
/** 从 from 飞到 to。外框是 frame 那么大，靠缩放变大变小；里面的画反着缩放，不会压扁，多出来的裁掉 */
export function flight(from: Box, to: Box, frame: Box, copies: readonly { width: number; height: number }[]): { frame: string[]; copies: string[][] } {
  const at = Array.from({ length: STEPS + 1 }, (_, i) => {
    const p = eased(i / STEPS)
    const mix = (a: number, b: number) => a + (b - a) * p
    return { x: mix(from.x, to.x), y: mix(from.y, to.y), width: mix(from.width, to.width), height: mix(from.height, to.height) }
  })
  const n = (value: number) => Number(value.toFixed(5))
  return {
    frame: at.map((b) => `translate(${n(b.x - frame.x)}px,${n(b.y - frame.y)}px) scale(${n(b.width / frame.width)},${n(b.height / frame.height)})`),
    copies: copies.map(({ width, height }) =>
      at.map((b) => {
        const by = Math.max(b.width / width, b.height / height)
        return `scale(${n((by * frame.width) / b.width)},${n((by * frame.height) / b.height)})`
      }),
    ),
  }
}

function play(p: Passage, el: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes, duration: number, easing: string): void {
  const it = el.animate(frames, { duration, easing, fill: 'both' })
  p.moves.push(it)
  p.left++
  const done = () => {
    p.left--
    if (current !== p) return
    if (p.open && !p.left) stop()
  }
  it.finished.then(done, done)
}
/** 照原样画一份，只给眼睛看：点不到，读屏和测试也找不到 */
function copyOf(el: HTMLElement): Copy {
  const [width, height] = [el.offsetWidth, el.offsetHeight]
  const layer = el.cloneNode(true) as HTMLElement
  for (const x of [layer, ...layer.querySelectorAll('*')]) for (const name of ['id', 'title', 'data-testid', 'data-morph', 'data-shown', 'tabindex']) x.removeAttribute(name)
  Object.assign(layer.style, { position: 'absolute', margin: '0', width: `${width}px`, height: `${height}px`, translate: 'none', opacity: '1' })
  const room = document.createElement('div')
  room.style.width = `${el.closest('main')?.clientWidth || innerWidth}px`
  room.append(layer)
  return { room, layer, width, height }
}
function ghostAt(box: Box, copy: Copy): HTMLElement {
  const el = document.createElement('div')
  el.dataset.passageGhost = ''
  el.setAttribute('aria-hidden', 'true')
  el.inert = true
  frameTo(el, box)
  fit(copy, box)
  el.append(copy.room)
  return el
}
const frameTo = (el: HTMLElement, { x, y, width, height }: Box) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })
/** 画放在外框的正中间，盖满外框 */
function fit({ layer, width, height }: Copy, box: Box) {
  const by = Math.max(box.width / width, box.height / height)
  Object.assign(layer.style, { left: `${(box.width - width) / 2}px`, top: `${(box.height - height) / 2}px`, transform: `scale(${by})` })
}
/** 飞着的那一张停下以前，原来的不画。收起过场时把它画回来 */
const hide = (p: Passage, el: HTMLElement) => {
  const was = el.style.opacity
  const show = () => {
    el.style.opacity = was
  }
  el.style.opacity = '0'
  p.after.push(show)
}
function fly(p: Passage, from: Box, to: Box, frame: Box, under: Copy, over: Copy) {
  const el = p.ghost
  if (!el) return
  el.dataset.flying = ''
  frameTo(el, frame)
  el.append(over.room)
  for (const copy of [under, over]) fit(copy, frame)
  const path = flight(from, to, frame, [under, over])
  play(p, el, { transform: path.frame }, FLY, 'linear')
  play(p, under.layer, { transform: path.copies[0] ?? [] }, FLY, 'linear')
  play(p, over.layer, { transform: path.copies[1] ?? [] }, FLY, 'linear')
  // 两张画取景不一样，慢慢叠着换会有两个影子：旧的不变淡，新的很快盖上去
  play(p, over.room, { opacity: [0, 1] }, ARRIVE, 'ease')
}

/** 画完这一帧就做，最多等 limit 毫秒 */
export function afterFrame(work: () => void, limit = 200): () => void {
  let timer = setTimeout(work, limit)
  const frame = requestAnimationFrame(() => {
    clearTimeout(timer)
    timer = setTimeout(work, 0)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/** 收起过场：动画停掉，借来的样子还回去。画面停在该有的样子上 */
function stop(): void {
  const p = current
  if (!p) return
  current = null
  clearTimeout(p.lost)
  delete document.documentElement.dataset.passage
  for (const a of p.moves) a.cancel()
  if (scenes.sheet) delete scenes.sheet.dataset.passing
  // 从正文返回、封面不在屏幕内或中途取消时，没有飞动的封面。
  p.ghost?.remove()
  for (const work of [...p.hidden, ...p.after]) work()
  raise(shown)
  usePassage.setState({ on: false })
}

// 切换前先放开焦点，以免隐藏书架时重新排版。回来时恢复到原来点过的按钮。
function blurLeaving(scene: Scene) {
  const on = document.activeElement
  const leaving = scene === 'read' ? scenes.shell : scenes.read
  if (on instanceof HTMLElement && leaving?.contains(on)) {
    if (scene === 'read') focused = on
    on.blur()
  }
}

/** 刚合上就再点开时，先还原封面，再让浏览器拍下书架。 */
export function prepareOpening(): void {
  stop()
  blurLeaving('read')
}

/** 上一次还没有放完，就从底停着的样子接着放。返回 false 是没有过场，马上换就行。 */
export function depart(scene: Scene): boolean {
  const { [scene === 'read' ? 'shell' : 'read']: leaving, sheet } = scenes
  const before = current && sheet ? Number(getComputedStyle(sheet).opacity) : 0
  blurLeaving(scene)
  stop()
  if (!animated() || !sheet || (shown === scene ? before <= 0 : !leaving)) return false
  const p: Passage = { way: scene === 'read' ? 'in' : 'out', at: performance.now(), arrived: false, open: false, ghost: null, plate: null, moves: [], left: 0, hidden: [], after: [] }
  current = p
  document.documentElement.dataset.passage = ''
  usePassage.setState({ on: true })
  if (shown === scene || !leaving) {
    // 还没有换过去又回头了：把底揭开
    p.arrived = true
    if (scene === 'shell') refocus()
    p.lost = setTimeout(stop, LOST)
    unveil(p, before, GONE)
    return true
  }
  sheet.dataset.passing = 'cover'
  p.lost = setTimeout(stop, LOST)
  if (p.way === 'out') {
    const plate = leaving.querySelector<HTMLElement>('[data-shown]')
    const book = plate?.closest<HTMLElement>('[data-reader-stage]')?.dataset.id
    // 一开始就放在底的上面：底盖住正文时，扉页的画一直是实的，不会先变白再跳回来
    if (plate && book && inSight(plate)) {
      const from = plate.getBoundingClientRect()
      const copy = copyOf(plate)
      p.plate = { el: plate, book, from, copy }
      p.ghost = ghostAt(from, copy)
      document.body.append(p.ghost)
    }
  }
  play(p, sheet, { opacity: [Math.max(before, HINT), 1] }, COVER, SOON)
  return true
}
/** 盖满了没有。主线程忙的时候动画自己报的时间是旧的，所以看钟 */
const covered = (p: Passage) => performance.now() - p.at >= COVER
/** 揭开底，露出换好的画面。旧的在这一刻收起来 */
function unveil(p: Passage, from: number, time: number): void {
  const { sheet } = scenes
  p.open = true
  for (const work of p.hidden.splice(0)) work()
  raise(shown)
  if (!sheet) {
    stop()
    return
  }
  sheet.dataset.passing = ''
  play(p, sheet, { opacity: [from, 0] }, time, SOON)
}

/** 藏着的画面里有东西重画，React 就再写一次 display:none。赶在排版以前拿掉 */
const bare = (el: HTMLElement) => {
  if (el.style.display) el.style.removeProperty('display')
}
const kept = typeof MutationObserver === 'undefined' ? null : new MutationObserver(([m]) => m && bare(m.target as HTMLElement))
/**
 * Activity 藏起画面用的是 display:none，排好的版全都丢掉，回来再排一遍。这里换成不丢版的藏法，
 * 要是底还没有盖满，先露着，盖满了才藏。一定要赶在任何人量排版以前：先藏再露，中间量过一次的话，就已经丢了。
 * - 书架标上 data-away：看不见、点不到、收不到键盘，动画停住（样式在 Screens）。
 * - 合上的书标上 data-closed，整个剪掉不画。换成别的藏法（display、visibility、不透明度是零），WebKit 都要把整章的样式重算一遍，
 *   停 45 到 90 毫秒；字留到放完以后一份一份拆（Screens）。
 */
export function uncover(scene: Scene): void {
  const { shell, read } = scenes
  const p = current && !current.arrived && current.way === (scene === 'read' ? 'in' : 'out') && !covered(current) ? current : null
  raise(p ? (scene === 'read' ? 'shell' : 'read') : scene)
  const old = scene === 'read' ? shell : read
  if (scene === 'shell') delete shell?.dataset.away
  kept?.disconnect()
  if (!old) return
  bare(old)
  kept?.observe(old, { attributeFilter: ['style'] })
  if (old === read) read.setAttribute('aria-hidden', 'true')
  const away = () => {
    old.dataset[old === read ? 'closed' : 'away'] = ''
  }
  if (p) p.hidden.push(away)
  else away()
}
/** 新的画面放进来了，还没有画到屏幕上 */
export function arrive(scene: Scene): void {
  const p = current
  shown = scene
  if (!p || p.arrived) return
  const next = scenes[scene]
  if (scene !== (p.way === 'in' ? 'read' : 'shell') || !next) {
    stop()
    return
  }
  p.arrived = true
  clearTimeout(p.lost)
  p.lost = setTimeout(stop, LOST)
  if (p.way === 'out') leave(p)
  if (covered(p)) unveil(p, 1, FADE)
  else setTimeout(() => current === p && unveil(p, 1, FADE), COVER - (performance.now() - p.at))
}
function leave(p: Passage): void {
  if (!p.plate || !p.ghost) return
  const { el, book, from, copy } = p.plate
  const cover = coverOf(book)
  // 封面不在眼前，没有地方可飞，就在原处淡掉
  if (!cover) {
    play(p, p.ghost, { opacity: [1, 0] }, GONE, SOON)
    return
  }
  hide(p, el)
  hide(p, cover)
  fly(p, from, cover.getBoundingClientRect(), from, copy, copyOf(cover))
}
