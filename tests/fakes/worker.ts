import type { Page } from '@playwright/test'

/** 导入到第二章就没有回音。这样有时间看“正在做”的样子 */
export const stuck = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    let chapters = 0
    Worker.prototype.postMessage = function (this: Worker, message: { name?: string }, ...rest: []) {
      if (message?.name === 'chapter' && !localStorage.getItem('goOn') && ++chapters > 1) return
      post.call(this, message, ...rest)
    }
  })
/** 下次打开时不再卡住 */
export const goOn = (page: Page): Promise<void> => page.evaluate(() => localStorage.setItem('goOn', '1'))

/** 第二次分句时模拟线程退出，每次重试都必须换线程。 */
export const interruptRetry = (page: Page) =>
  page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    const used = new WeakSet<Worker>()
    let plans = 0
    Worker.prototype.postMessage = function (this: Worker, message: { id: number; name?: string }, ...rest: []) {
      if (message?.name === 'plan') {
        if (used.has(this)) throw new Error('Reused failed worker')
        used.add(this)
        if (++plans === 2) {
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, error: 'worker.closed' } })))
          return
        }
      }
      post.call(this, message, ...rest)
    }
  })
