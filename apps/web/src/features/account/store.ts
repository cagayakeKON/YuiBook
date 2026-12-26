import { createDialogStore } from '../../ui/index.ts'

/** 打开时要做的事。注册、重设密码、放不放进账号是接着走到的 */
export type Start = { at: 'signIn'; email?: string; inline?: boolean } | { at: 'code'; code?: string; forgot?: boolean; inline?: boolean } | { at: 'password' } | { at: 'leave' }
export const accountDialog = createDialogStore<Start>()
/** 选同步服务器。back 是从登录那边过来的，做完、关掉都回到那里 */
export const serverDialog = createDialogStore<{ back?: boolean }>()
