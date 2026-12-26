import type { Rung } from '@yuibook/shared'
import { report } from '../../diagnostics.ts'
import { background, handleFailure } from '../../errors.ts'
import { type Trouble, troubleOf } from './server.ts'

export interface SyncState {
  /** 上次全部同步好是什么时候 */
  at: number | null
  /** 做得久了才算，一闪而过的不显示 */
  working: boolean
  trouble: Trouble | null
  /** 还有几处没有交上去，包括排着队的大文件 */
  waiting: number
  /** 太大、只能留在这台设备上的有几条 */
  held: number
}
export interface Around {
  set(change: Partial<SyncState>): void
  /** 听服务器说“各变到第几号了”。断了、不会自己接上时叫 onEnd。返回关掉它的函数 */
  openBell(onRing: (now: Rung) => void, onEnd: () => void): () => void
  /** 几个标签页一次只有一个在同步 */
  alone(job: () => Promise<void>): Promise<void>
  isVisible(): boolean
  /** 登录没有了，停下来 */
  onSignedOut(): void
}

/** 要对的几种东西合在一起。画面、测试用的都是它 */
export interface Whole {
  /** 对一遍。pull 是 false 时只交本机的 */
  run(pull?: boolean): Promise<void>
  /** 还有几处没有交上去 */
  waiting(): Promise<number>
  conflicts?(): Promise<number>
  complete?(at: number): Promise<void>
  /** 太大、交不上去的有几条 */
  held(): number
  /** 服务器那边有没有还没拉的 */
  isBehind(now: Rung): boolean
  /** 本机改了东西。often 是一直在变的，例如读到哪一句，攒着交 */
  onChange(listener: (often: boolean) => void): () => void
}

/** 改完停这么久就交。一直在改的，最多等这么久。读到哪一句一直在变，也是隔这么久交一次 */
const SOON = 2000
const LATEST = 10_000
/** 连不上时隔多久再试，一次比一次久 */
const AGAIN = [5000, 15_000, 60_000, 300_000]
const waitAfter = (times: number) => AGAIN[Math.min(times, AGAIN.length) - 1] ?? 0
const SLOW = 400

/** 登录没有了：过期、被别的设备退出，或者浏览器里已经换成另一个账号 */
export const needsSignIn = (trouble: Trouble | null): boolean => trouble === 'signedOut' || trouble === 'otherAccount'

/** 什么时候同步：打开应用、改了东西、服务器说有变化、联上网、回到应用。平时不定时去问 */
export function keepSynced(sync: Whole, { set, openBell, alone, isVisible, onSignedOut }: Around) {
  let stopped = false
  let running: Promise<void> | null = null
  let more = false
  let wantsPull = false
  let timer: ReturnType<typeof setTimeout> | undefined
  /** 这一批修改从什么时候开始的，打算什么时候交。0 是没有要交的 */
  let since = 0
  let due = 0
  let fails = 0
  let closeBell: (() => void) | null = null
  let bellFails = 0

  const later = (wait: number, pull: boolean) => {
    clearTimeout(timer)
    timer = setTimeout(() => void go(pull), wait)
  }
  const count = () => background(async () => set({ waiting: await sync.waiting() }), { area: 'sync', level: 'warning', code: 'storage.read', recovering: true })
  const hangUp = () => {
    closeBell?.()
    closeBell = null
  }
  const listen = () => {
    if (closeBell || stopped || !isVisible()) return
    closeBell = openBell(
      async (now) => {
        bellFails = 0
        // 可能是自己刚交上去的，等手上的做完再比
        await running
        if (sync.isBehind(now)) void go(true)
      },
      () => {
        closeBell = null
        if (!stopped && !fails) later(waitAfter(++bellFails), true)
      },
    )
  }
  async function loop(): Promise<void> {
    while (more && !stopped) {
      more = false
      clearTimeout(timer)
      since = due = 0
      const pull = wantsPull
      wantsPull = false
      const slow = setTimeout(() => set({ working: true }), SLOW)
      try {
        await alone(async () => {
          await sync.run(pull)
          const waiting = await sync.waiting()
          const at = Date.now()
          const held = sync.held()
          const complete = !waiting && !held && !(await sync.conflicts?.())
          if (complete) await sync.complete?.(at)
          set({ trouble: null, waiting, held, ...(complete && { at }) })
          report({ area: 'sync', level: 'info', code: complete ? 'sync.done' : 'sync.pending' })
        })
        fails = 0
        listen()
      } catch (e) {
        const trouble = troubleOf(e)
        if (trouble === 'moved') {
          // 这一页要重新打开了。没有交的留在本机，不再试
          stop()
          break
        }
        handleFailure(e, { area: 'sync', level: 'warning', code: trouble === 'offline' ? 'sync.offline' : 'sync.failed', visible: true })
        wantsPull = true
        more = false
        await count()
        set({ trouble })
        if (needsSignIn(trouble)) {
          stop()
          onSignedOut()
        } else if (!stopped) later(waitAfter(++fails), true)
      } finally {
        clearTimeout(slow)
        set({ working: false })
      }
    }
  }
  /** 对一遍。正在做的话，做完再做一遍 */
  function go(pull: boolean): Promise<void> {
    if (stopped) return Promise.resolve()
    wantsPull ||= pull
    more = true
    running ??= loop().finally(() => {
      running = null
    })
    return running
  }
  const off = sync.onChange((often) => {
    if (stopped) return
    // 连不上时到点会再试，改一下就试一次只是白费电
    if (fails) return void count()
    const now = Date.now()
    since ||= now
    due = often ? due || now + LATEST : Math.min(now + SOON, since + LATEST)
    later(Math.max(0, due - now), wantsPull)
  })
  function stop() {
    stopped = true
    clearTimeout(timer)
    hangUp()
    off()
  }
  void go(true)

  return {
    stop,
    /** 用户点了“现在同步”，或者刚联上网、刚回到应用：不等了 */
    now(): Promise<void> {
      fails = 0
      return go(true)
    },
    /** 要离开应用了：没有交的马上交，不再听通知 */
    leave(): void {
      hangUp()
      if (since) void go(false)
    },
  }
}
export type Keeper = ReturnType<typeof keepSynced>
