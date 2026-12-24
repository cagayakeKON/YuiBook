import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { contentStore } from '../../data/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { importJob } from '../../engine/text/index.ts'
import { fallback } from '../../errors.ts'

/** 取出来的图片地址。离开这本书时一起放掉 */
const urls = new Map<string, string>()
/** 宽是高的几倍。夹在字里的图先知道占多宽，读进来时就不用再排一次 */
const ratios = new Map<string, number>()
export const ratioOf = (url: string): number | undefined => ratios.get(url)
export async function measureImage(url: string): Promise<void> {
  const image = new Image()
  image.src = url
  await image.decode()
  if (image.naturalHeight) ratios.set(url, image.naturalWidth / image.naturalHeight)
}
/** 每离开一次加一。离开以后才取到的图不留 */
let visit = 0
export function releaseImages(): void {
  visit++
  for (const url of urls.values()) URL.revokeObjectURL(url)
  urls.clear()
  ratios.clear()
}
/** 取一张图的地址，取过的直接用 */
export async function imageOf(bookId: string, file: string): Promise<string | null> {
  const key = `${bookId}/${file}`
  const known = urls.get(key)
  if (known) return known
  const mine = visit
  const found = await fallback(() => contentStore.imageUrl(bookId, file), null, { area: 'reader', level: 'warning', code: 'reader.image' })
  if (!found) return null
  const first = urls.get(key)
  if (first || mine !== visit) {
    URL.revokeObjectURL(found)
    return first ?? null
  }
  urls.set(key, found)
  return found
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
    void imageOf(bookId, file).then((found) => {
      if (found && live) setUrl(found)
    })
    return () => {
      live = false
    }
  }, [key, bookId, file, importing])
  return url
}
