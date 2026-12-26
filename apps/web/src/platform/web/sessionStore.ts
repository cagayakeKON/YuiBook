import { createVault } from './vault.ts'

// 登录和 AI 密钥分开。会话没有供人辨认的尾号，不留任何明文片段。
// 原生 Android 会话由 data/sync/session.ts 的原生会话存储单独管理，避免 Cookie 可用时被误删。
export const sessionStore = createVault('yuibook-sync-session', { keepTail: false })
