import { type AppAsked, type AppKeys, type AppScope, type AppsView, appAsked, appGoTo, appKeys, appsView, appUndone, signedIn } from '@yuibook/shared'
import { z } from 'zod'
import { askServer } from './sync/server.ts'

/** 设置里的“连接的应用” */
export const connected = {
  page: (key: 'before' | 'only', id: string): Promise<AppsView> => askServer(appsView, 'GET', `/api/apps?${key}=${encodeURIComponent(id)}`),
  view: (): Promise<AppsView> => askServer(appsView, 'GET', '/api/apps'),
  open: (open: boolean): Promise<AppsView> => askServer(appsView, 'POST', '/api/apps/open', { open }),
  disconnect: (id: string): Promise<AppsView> => askServer(appsView, 'DELETE', `/api/apps/${encodeURIComponent(id)}`),
  /** 撤销它改的一次。返回有几条后来又改过，没有动 */
  undo: async (id: string): Promise<number> => (await askServer(appUndone, 'POST', `/api/apps/changes/${encodeURIComponent(id)}/undo`, {})).kept,
  register: (name: string, redirect: string): Promise<AppKeys> => askServer(appKeys, 'POST', '/api/apps/manual', { name, redirect }),
}

/** 同意给外面的应用看什么，只能对着发令牌的这个网址说，和同步用哪一台没有关系 */
const anyone = { anyone: true, at: '' }
/** 授权画面用的。那一页只看浏览器里登录着谁，不碰这台设备上的书 */
export const consent = {
  ask: (query: string): Promise<AppAsked> => askServer(appAsked, 'POST', '/api/apps/ask', { query }, anyone),
  /** 回答允许不允许，返回接着跳到哪里 */
  answer: async (query: string, allow: boolean, scopes: readonly AppScope[], asked: AppAsked): Promise<string> => (await askServer(appGoTo, 'POST', '/api/apps/answer', { query, allow, scopes, enable: allow && !asked.open, revision: asked.revision }, anyone)).url,
  signIn: (email: string, password: string): Promise<unknown> => askServer(z.object({ user: signedIn }), 'POST', '/api/auth/sign-in/email', { email, password }, anyone),
}
