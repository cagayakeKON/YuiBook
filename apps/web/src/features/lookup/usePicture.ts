import { useEffect, useState } from 'react'
import { contentStore } from '../../data/index.ts'
import { onSynced } from '../../data/sync/index.ts'
import { pictureIn } from '../../engine/explain/index.ts'
import { fallback } from '../../errors.ts'
import { examplePicture } from './examples.ts'

/** 结果里的图片怎么显示。用户放进来的存在本机，先读出来；清理掉了是 null，正在读是空的 */
export function usePicture(image: string | undefined): { src: string | null; own: boolean } {
  const path = image ? pictureIn(image) : null
  const [found, setFound] = useState<{ path: string; src: string | null } | null>(null)
  useEffect(() => {
    if (!path) return
    let gone = false
    const set = (v: unknown) => gone || setFound({ path, src: typeof v === 'string' ? v : null })
    // 索引和文件清单分批到达。若先在新设备打开了收藏，同步完成后重读缺失的图片。
    let busy = false
    let ready = false
    let pending = false
    const read = () => {
      if (gone || ready) return
      if (busy) {
        pending = true
        return
      }
      busy = true
      void fallback(() => contentStore.read(path), null, { area: 'lookup', level: 'warning', code: 'lookup.picture' }).then((data) => {
        busy = false
        ready = typeof data === 'string'
        set(data)
        if (pending) {
          pending = false
          read()
        }
      })
    }
    const stop = onSynced(read)
    read()
    return () => {
      gone = true
      stop()
    }
  }, [path])
  if (!path) return { src: image ? examplePicture(image) : null, own: !!image?.startsWith('data:') }
  return { src: found?.path === path ? found.src : '', own: true }
}
