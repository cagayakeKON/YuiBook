import { type DesktopService, keyMark } from '@yuibook/shared/desktop-names'
import type { Vault } from '../web/vault.ts'
import { desktop } from './bridge.ts'

/**
 * 桌面版的密钥只在主进程里。网页读到的是一个记号，请求发往那一家服务时，主进程才换成真的。
 * 所以浏览器的存储里没有密钥，也没有加密后的那一份。
 */
export function desktopVault(space: string): Vault {
  const bridge = () => {
    const now = desktop()
    if (!now) throw new Error('storage.read')
    return now
  }
  return {
    tails: async () => ({ ...(await bridge().keyTails({ space })) }),
    read: async (id) => ((await bridge().keyTails({ space }))[id as DesktopService] === undefined ? null : keyMark(id as DesktopService)),
    save: async (id, secret) => bridge().keySave({ space, service: id as DesktopService, secret }),
    async remove(id) {
      const service = id as DesktopService
      const { undo } = await bridge().keyRemove({ space, service })
      return async () => bridge().keyRestore({ space, service, undo })
    },
  }
}
