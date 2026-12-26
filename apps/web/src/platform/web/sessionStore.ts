import { createVault } from './vault.ts'

// 登录和 AI 密钥分开。会话没有供人辨认的尾号，不留任何明文片段。
export const sessionStore = createVault('yuibook-sync-session', { keepTail: false })
