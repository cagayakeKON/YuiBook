import type { Sound } from '../../engine/playback.ts'

/** 录音可能有几百 MB。只保留正在播的和刚打开的，换掉的地址交还浏览器。 */
export function createRecordingUrls(active: () => string | undefined) {
  const cache = new Map<string, Sound['url']>()
  const blobs = new Map<string, { data: Blob; online?: () => Promise<string | null> }>()
  const stale = new Set<string>()
  const release = (url: Sound['url']) => {
    if (typeof url === 'string' && url.startsWith('blob:')) {
      blobs.delete(url)
      URL.revokeObjectURL(url)
    }
  }
  const clear = (remove: (key: string, url: Sound['url']) => boolean) => {
    const keep = active()
    for (const [key, url] of cache) {
      if (key === keep || !remove(key, url)) continue
      cache.delete(key)
      stale.delete(key)
      release(url)
    }
  }
  const expire = () => clear((key, url) => stale.has(key) && (url === null || (typeof url === 'string' && !url.startsWith('blob:'))))
  return {
    // 原生播放器直接切片读取原始 Blob，避免 fetch 对象地址又读一遍整本录音。
    localUrl(data: Blob, online?: () => Promise<string | null>) {
      const url = URL.createObjectURL(data)
      blobs.set(url, { data, online })
      return url
    },
    blob: (url: string) => blobs.get(url)?.data,
    online: async (url: string) => (await blobs.get(url)?.online?.()) ?? null,
    get(key: string, load: () => Promise<string | null>): Sound['url'] {
      expire()
      const known = cache.get(key)
      if (known !== undefined) return known
      clear(() => true)
      const wait = load()
      cache.set(key, wait)
      // 准备录音时还没人等结果，也要处理失败。真正播放时仍由播放器提示。
      void wait.then(
        (url) => {
          if (cache.get(key) === wait) {
            cache.set(key, url)
            expire()
          } else release(url)
        },
        () => {
          if (cache.get(key) === wait) {
            cache.delete(key)
            stale.delete(key)
          }
        },
      )
      return wait
    },
    /** 刚从云端下载好，或者刚找到文件，下次播放再查。 */
    refresh() {
      for (const key of cache.keys()) stale.add(key)
      expire()
    },
    expire,
    prune: (removed: (key: string) => boolean) => clear(removed),
  }
}
