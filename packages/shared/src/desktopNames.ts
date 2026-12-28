/** 桌面版桥上的名字。预加载只认这几张表，这里不引用别的东西，免得把整份核对规则带进沙盒 */

/** 网页和主进程对不上时，网页当作没有桌面能力 */
export const DESKTOP_BRIDGE_VERSION = 1
/** 和 Android 相同的来源，同步服务已经信任它 */
export const DESKTOP_ORIGIN = 'https://localhost'
/** 一次过桥最多这么多字节。大文件分段传 */
export const DESKTOP_CHUNK = 4 * 1024 * 1024

export const DESKTOP_SERVICES = ['openrouter', 'deepgram'] as const
export type DesktopService = (typeof DESKTOP_SERVICES)[number]
/** 网页拿到的不是密钥，只是一个记号。主进程发往这家服务时才换成真的 */
export const keyMark = (service: DesktopService): string => `yuibook-desktop-key-${service}`

export const DESKTOP_CALLS = [
  'enter',
  'language',
  'ready',
  'keyTails',
  'keySave',
  'keyRemove',
  'keyRestore',
  'sessionFind',
  'sessionHold',
  'sessionBind',
  'sessionDrop',
  'sessionHas',
  'filesPick',
  'filesNext',
  'filesRead',
  'filesClose',
  'fileSave',
  'playing',
  'work',
  'theme',
  'mini',
  'storageInfo',
  'cachePick',
  'cacheReset',
  'cacheClear',
  'cacheReveal',
  'settingsRead',
  'settingsWrite',
  'stageBegin',
  'stageWrite',
  'stageCommit',
  'stageAbort',
  'transferAdd',
  'transferRead',
  'transferPause',
  'transferResume',
  'transferCancel',
  'transferStatus',
  'transferList',
  'transferAck',
  'aiAdd',
  'aiPause',
  'aiResume',
  'aiCancel',
  'aiStatus',
  'aiList',
  'aiAck',
  'aiResult',
  'aiDrop',
  'workPause',
  'quitReady',
  'updateStatus',
  'updateCheck',
  'updatePrepare',
  'updateInstall',
  'updateRelease',
  'lookupTake',
  'lookupShow',
] as const
export type DesktopCallName = (typeof DESKTOP_CALLS)[number]
export const DESKTOP_EVENTS = ['files', 'command', 'go', 'transfer', 'ai', 'update', 'quit', 'stay', 'resume', 'lookup', 'lookupFavorite', 'lookupOpen', 'mini'] as const
export type DesktopEventName = (typeof DESKTOP_EVENTS)[number]
/** 小窗、托盘、任务栏和菜单能发的播放指令 */
export const DESKTOP_COMMANDS = ['toggle', 'play', 'pause', 'previous', 'next', 'rate', 'loop', 'gap', 'show', 'stop'] as const
export const MINI_CALLS = ['read', 'send', 'close', 'resize'] as const
export const QUICK_CALLS = ['read', 'submit', 'favorite', 'open', 'close', 'resize'] as const
