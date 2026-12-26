import { isAndroidNative } from './bridge.ts'

export interface YuiBookVaultPlugin {
  putSecret(options: { space?: string; service: string; secret: string }): Promise<{ ok: boolean; version?: number }>
  removeSecret(options: { space?: string; service: string }): Promise<{ ok: boolean }>
  hasSecret(options: { space?: string; service: string }): Promise<{ has: boolean; version?: number }>
  putSession(options: { space?: string; server: string; accountId: string; token: string }): Promise<{ ok: boolean; version?: number }>
  removeSession(options: { space?: string; server: string }): Promise<{ ok: boolean }>
  hasSession(options: { space?: string; server: string }): Promise<{ has: boolean; version?: number }>
}

function vaultPlugin(): YuiBookVaultPlugin | null {
  if (!isAndroidNative() || typeof window === 'undefined') return null
  return (window as unknown as { Capacitor?: { Plugins?: { YuiBookVault?: YuiBookVaultPlugin } } }).Capacitor?.Plugins?.YuiBookVault ?? null
}

export const hasNativeVault = (): boolean => vaultPlugin() !== null

/** 将 AI 密钥按数据空间单向镜像到 Android Keystore；失败时抛错，不静默吞掉 */
export async function mirrorNativeSecret(space: string, service: string, secret: string): Promise<void> {
  const plugin = vaultPlugin()
  if (!plugin || !service || !secret) return
  await plugin.putSecret({ space, service, secret })
}

export async function removeNativeSecret(space: string, service: string): Promise<void> {
  const plugin = vaultPlugin()
  if (!plugin || !service) return
  await plugin.removeSecret({ space, service })
}

/** 将跨站同步会话按数据空间单向镜像到 Android Keystore；失败时抛错 */
export async function mirrorNativeSession(space: string, server: string, accountId: string, token: string): Promise<void> {
  const plugin = vaultPlugin()
  if (!plugin || !server || !accountId || !token) return
  await plugin.putSession({ space, server, accountId, token })
}

export async function removeNativeSession(space: string, server: string): Promise<void> {
  const plugin = vaultPlugin()
  if (!plugin || !server) return
  await plugin.removeSession({ space, server })
}

export async function hasNativeSession(space: string, server: string): Promise<boolean> {
  const plugin = vaultPlugin()
  if (!plugin || !server) return false
  const res = await plugin.hasSession({ space, server })
  return Boolean(res?.has)
}
