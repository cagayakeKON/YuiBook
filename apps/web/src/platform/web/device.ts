import type { DeviceKind } from '@yuibook/shared'

/** 这是什么设备，登录时告诉服务器，好在“账号”里认出来。iPad 的浏览器会说自己是 Mac，要看能不能多点触摸 */
export function deviceKind({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): DeviceKind {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone'
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ipad'
  if (/Android/.test(userAgent)) return 'android'
  if (/Windows/.test(userAgent)) return 'windows'
  if (/Macintosh/.test(userAgent)) return 'mac'
  return /Linux|CrOS/.test(userAgent) ? 'linux' : 'other'
}

/** 内存很小的设备：看不见的画面不留着。浏览器不说有多少内存（iPad 都不说），就当作够用 */
export const scarceMemory = (): boolean => ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 2
