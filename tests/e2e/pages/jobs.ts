import type { Activity } from '@yuibook/web/src/data/index.ts'
import { ids } from '@yuibook/web/src/testids.ts'
import { Base } from './base.ts'

/** 后台任务：入口和画面 */
export class Jobs extends Base {
  readonly entry = this.get(ids.jobs.open)
  readonly dialog = this.get(ids.jobs.dialog)
  readonly rows = this.get(ids.jobs.row)
  item = (id: string) => this.get(ids.jobs.row, id)
  stage = (id: string) => this.item(id).getByTestId(ids.jobs.stage)
  progress = (id: string) => this.item(id).getByTestId(ids.jobs.progress)
  more = (id: string) => this.item(id).getByTestId(ids.jobs.more)
  readonly notice = this.get(ids.jobs.notice)
  readonly openSettings = this.get(ids.jobs.openSettings)
  readonly openSpace = this.get(ids.jobs.openSpace)
  readonly signIn = this.get(ids.jobs.signIn)
  readonly close = this.get(ids.jobs.close)
  readonly pauseAll = this.get(ids.jobs.pauseAll)
  recover = (reason: string) => this.get(ids.jobs.recover, reason)
  readonly resumeAll = this.get(ids.jobs.resumeAll)
  row = (state: 'waiting' | 'running' | 'paused' | 'failed' | 'done') => this.rows.and(this.page.locator(`[data-state="${state}"]`))
  pause = () => this.get(ids.jobs.pause).click()
  resume = () => this.get(ids.jobs.resume).click()
  async cancel() {
    await this.get(ids.jobs.more).click()
    await this.get(ids.jobs.menuCancel).click()
  }
  /** 让画面以为别的标签页正在做这些事，各种状态都能看到样子 */
  pretend = (jobs: { id: string; activity?: Activity; kind: 'import' | 'align' | 'upload' | 'download' | 'speech' | 'explain'; bookId: string; state: string; done: number; total: number; cost?: number; error?: string }[]) =>
    this.page.evaluate(async (list) => {
      // 模拟的另一页必须持有同一把锁，否则应用会立即接管“运行中”的任务。
      for (const { id, kind, state } of list) {
        if (state !== 'running' || !navigator.locks) continue
        const name = `yuibook.jobs.${['align', 'speech', 'explain'].includes(kind) ? 'paid' : id}`
        await new Promise<void>((acquired) => {
          void navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
            acquired()
            if (lock) await new Promise<void>((release) => window.addEventListener('pagehide', () => release(), { once: true }))
          })
        })
      }
      const channel = new BroadcastChannel('yuibook.jobs')
      for (const [order, j] of list.entries()) channel.postMessage({ id: j.id, job: { cost: 0, error: null, ...j, order } })
      channel.close()
    }, jobs)
}
