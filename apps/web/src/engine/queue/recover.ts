import { deepgram } from '../deepgram/index.ts'
import { openrouter } from '../openrouter/index.ts'
import { queue } from './index.ts'

const SERVICES = { openrouter, deepgram } as const

/** 密钥换好了、额度加上了，因为它停下的事自己接着做。人在别的网页上处理，所以回到这里时再问一次 */
export function watchServices(): void {
  for (const id of ['openrouter', 'deepgram'] as const) {
    SERVICES[id].connection.subscribe(({ state, usage, problem, pending }, old) => {
      // 刚打开时只知道存着一把，还没有问过对方
      if (state !== 'on' || problem || pending || old.state === 'loading') return
      queue.recovered(`${id}.key`)
      if (!usage || usage.limit === null || usage.used < usage.limit) queue.recovered(`${id}.credit`)
    })
    void SERVICES[id].look()
  }
  globalThis.document?.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    for (const id of ['openrouter', 'deepgram'] as const) if (Object.values(queue.jobs.getState()).some((j) => j.error?.startsWith(id))) void SERVICES[id].refresh()
  })
}
