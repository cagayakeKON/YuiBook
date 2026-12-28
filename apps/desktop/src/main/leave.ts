import { randomUUID } from 'node:crypto'

interface Deps {
  /** 界面还在不在。没有起来、已经崩溃的不用等它 */
  alive(): boolean
  ask(request: { id: string }): void
  /** 没有走成：放开刚才的暂停 */
  stay(): void
  hold(on: boolean): Promise<void>
  /** 存不了时问用户还走不走 */
  confirm(): Promise<boolean>
  /** 等在途的付费请求收完 */
  finish(): Promise<void>
  leave(): void
  patience?: number
}

/**
 * 退出：先停收新的付费请求，请界面把位置、笔记和进度写完，再关后台。
 * 有一步没有成就问用户，选择留下就把暂停全部放开。藏到托盘不走这里。
 * 安装更新由界面先保存（app/UpdateGate.tsx），存好了才叫 update.ts 安装。
 */
export function createLeave({ alive, ask, stay, hold, confirm, finish, leave, patience = 45_000 }: Deps) {
  let going: { id: string; answer(ok: boolean): void } | null = null
  let started = false
  let leaving = false
  const save = () =>
    new Promise<boolean>((resolve) => {
      if (!alive()) return resolve(true)
      const id = randomUUID()
      const timer = setTimeout(() => answer(false), patience)
      const answer = (ok: boolean) => {
        clearTimeout(timer)
        going = null
        resolve(ok)
      }
      going = { id, answer }
      ask({ id })
    })
  return {
    leaving: () => leaving,
    /** 界面的回答。不是这一次问的不算 */
    answer(id: string, ok: boolean) {
      if (going?.id === id) going.answer(ok)
    },
    /** 界面崩溃了，不用再等 */
    lost: () => going?.answer(true),
    async quit(): Promise<boolean> {
      if (started || leaving) return false
      started = true
      try {
        await hold(true)
        if (!(await save()) && !(await confirm())) {
          await hold(false)
          stay()
          return false
        }
        leaving = true
        await finish()
        leave()
        return true
      } finally {
        started = false
      }
    },
    /** 安装程序已经起来，马上就走，不再问 */
    async commit() {
      leaving = true
      await finish()
      leave()
    },
  }
}
export type Leave = ReturnType<typeof createLeave>
