import { type AppAsked, type AppKeys, type AppScope, type AppsView, appAsked, appGoTo, appKeys, appsView, appUndone, signedIn } from '@yuibook/shared'
import { z } from 'zod'
import { askServer } from './sync/server.ts'

/** 设置里的“连接的应用” */
export const connected = {
  view: (): Promise<AppsView> => askServer(appsView, 'GET', '/api/apps'),
  open: (open: boolean): Promise<AppsView> => askServer(appsView, 'POST', '/api/apps/open', { open }),
  disconnect: (id: string): Promise<AppsView> => askServer(appsView, 'DELETE', `/api/apps/${encodeURIComponent(id)}`),
  /** 撤销它改的一次。返回有几条后来又改过，没有动 */
  undo: async (id: string): Promise<number> => (await askServer(appUndone, 'POST', `/api/apps/changes/${encodeURIComponent(id)}/undo`, {})).kept,
  register: (name: string, redirect: string): Promise<AppKeys> => askServer(appKeys, 'POST', '/api/apps/manual', { name, redirect }),
}

const anyone = { anyone: true }
/** 授权画面用的。那一页只看浏览器里登录着谁，不碰这台设备上的书 */
export const consent = {
  ask: (query: string): Promise<AppAsked> => askServer(appAsked, 'POST', '/api/apps/ask', { query }, anyone),
  /** 回答允许不允许，返回接着跳到哪里 */
  answer: async (query: string, allow: boolean, scopes: readonly AppScope[]): Promise<string> => (await askServer(appGoTo, 'POST', '/api/apps/answer', { query, allow, scopes }, anyone)).url,
  open: (): Promise<unknown> => askServer(appsView, 'POST', '/api/apps/open', { open: true }, anyone),
  signIn: (email: string, password: string): Promise<unknown> => askServer(z.object({ user: signedIn }), 'POST', '/api/auth/sign-in/email', { email, password }, anyone),
}
