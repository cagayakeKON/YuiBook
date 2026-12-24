import { handleFailure } from '../errors.ts'

/** 只用于会在下次打开、读取或同步时重试的后台操作。 */
export const readLater = { area: 'storage', code: 'storage.read', level: 'warning', recovering: true } as const
export const syncLater = { area: 'sync', code: 'sync.failed', level: 'warning', recovering: true } as const
export const watchFailed = (error: unknown): void => handleFailure(error, readLater)
