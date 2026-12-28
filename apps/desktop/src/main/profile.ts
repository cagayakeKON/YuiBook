import { join } from 'node:path'
import { app } from 'electron'

/** 三种包互不相干：名字、身份、资料文件夹都不同。正式版的这几个名字定下来就不能再改 */
const NAMES = { release: ['YuiBook', 'app.yuibook.desktop'], test: ['YuiBook Test', 'app.yuibook.desktop.test'], dev: ['YuiBook Dev', 'app.yuibook.desktop.dev'] } as const
export const [NAME, APP_ID] = NAMES[__CHANNEL__]
/** 书库、登录和设置都在这个分区里。改了名字，用户的书就像没有了一样 */
export const PARTITION = 'persist:yuibook'

export function useProfile(): string {
  app.setName(NAME)
  app.setAppUserModelId(APP_ID)
  // 自动测试每次用一个新的文件夹。正式版不认这个开关
  const own = __CHANNEL__ === 'release' ? '' : app.commandLine.getSwitchValue('user-data-dir')
  const data = own || join(app.getPath('appData'), NAME)
  app.setPath('userData', data)
  app.setPath('sessionData', data)
  return data
}
