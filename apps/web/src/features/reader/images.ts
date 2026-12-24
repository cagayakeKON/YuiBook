import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { contentStore } from '../../data/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { importJob } from '../../engine/text/index.ts'
import { fallback } from '../../errors.ts'

/** 取出来的图片地址。离开这本书时一起放掉 */
const urls = new Map<string, string>()
export function releaseImages(): void {
  for (const url of urls.values()) URL.revokeObjectURL(url)
  urls.clear()
}
/** 书里的一张图。还没有存好时是 null，导入做完以后再取一次 */
export function useBookImage(bookId: string, file: string): string | null {
  const key = `${bookId}/${file}`
  const [url, setUrl] = useState(() => urls.get(key) ?? null)
  const importing = useStore(queue.jobs, (jobs) => importJob(bookId) in jobs)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 导入做完时要重新取
  useEffect(() => {
    let live = true
    const known = urls.get(key)
    if (known || !file) return setUrl(known ?? null)
    void fallback(() => contentStore.imageUrl(bookId, file), null, { area: 'reader', level: 'warning', code: 'reader.image' }).then((found) => {
      if (!found) return
      if (!live) return URL.revokeObjectURL(found)
      const first = urls.get(key)
      if (first) URL.revokeObjectURL(found)
      else urls.set(key, found)
      setUrl(first ?? found)
    })
    return () => {
      live = false
    }
  }, [key, bookId, file, importing])
  return url
}
