import { desktop } from './bridge.ts'

/** 浏览器不留 Cookie 时的备用登录。网页手里只有记号，和 data/sync/session.ts 要的样子一样 */
export const desktopSessionStore = {
  async read(server: string): Promise<string | null> {
    const found = await desktop()?.sessionFind({ server })
    return found ? JSON.stringify({ account: found.account, value: found.handle }) : null
  },
  async save(server: string, saved: string): Promise<void> {
    const { account, value } = JSON.parse(saved) as { account: string; value: string }
    await desktop()?.sessionHold({ server, account, handle: value })
  },
  /** 只收回前台用的。后台传输的那一份由 desktopSessions 收回 */
  async remove(server: string): Promise<void> {
    await desktop()?.sessionDrop({ server, keepBackground: true })
  },
}
