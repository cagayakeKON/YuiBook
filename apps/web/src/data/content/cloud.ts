/** 本机没有的文件从哪里拿。没有登录时什么都没有，照样能用 */
export interface CloudFiles {
  /** 这几个里手上没有的，拿来存在本机。云端也没有的不管 */
  need(paths: readonly string[]): Promise<void>
  /** 以这几个字开头、手上没有的 */
  under(prefix: string): string[]
  /** 云端有没有，不管手上有没有 */
  has(path: string): boolean
  /** 看看别的设备解释过、念过这本书的哪几句。连不上就按手上有的来 */
  freshen(bookId: string): Promise<void>
  /** 清理已同步的内容前，先在同步锁内读齐其他设备的记录。 */
  forCleanup?(bookId: string | null, job: () => Promise<void>): Promise<void>
  /** 不下载、边下边听的地址 */
  listen(path: string, localSize?: number): Promise<string | null>
}
const NONE: CloudFiles = { need: async () => undefined, under: () => [], has: () => false, freshen: async () => undefined, listen: async () => null }
export let cloud: CloudFiles = NONE
/** 登录以后由同步接上。后台线程里没有，要的东西先由页面拿好 */
export const connectCloud = (files: CloudFiles | null): void => {
  cloud = files ?? NONE
}
