import { deviceKind } from '../../../platform/index.ts'

/** 仅手机设备使用独立手机设置界面；窄屏桌面窗口、iPad 分屏和安卓平板沿用原有弹窗/分类页。 */
export function isPhoneDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  const kind = deviceKind(nav)
  if (kind === 'iphone') return true
  return kind === 'android' && /Mobile/.test(nav.userAgent)
}
