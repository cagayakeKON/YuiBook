import { z } from 'zod'
import { nameHere } from './space.ts'

/**
 * 离开时眼前只有图的书：停在哪一章的哪张图。进度只记读到哪一句，图里没有句子，那边写不下。
 * sentence 是那时进度里的那一句。后来又读到了别处（从头读、朗读、别的设备），两边对不上，这张图就不再算数。
 * 和上次眼前的那一页（lastPage.ts）一样只留在这台设备上，不同步。丢了也只是回到最近读过的那一句。
 */
const saved = z.object({ chapter: z.string(), block: z.string(), sentence: z.string().nullable() })
/** 哪一章里的哪一块 */
export type PicturePlace = Pick<z.infer<typeof saved>, 'chapter' | 'block'>

const KEY = nameHere('yuibook.lastPictures')
/** 只留最近停过的几本 */
const KEPT = 30

function readAll(): [string, unknown][] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(all) ? all.filter((x): x is [string, unknown] => Array.isArray(x) && typeof x[0] === 'string') : []
  } catch {
    return []
  }
}
function find(all: [string, unknown][], bookId: string) {
  const found = saved.safeParse(all.find(([id]) => id === bookId)?.[1])
  return found.success ? found.data : null
}

/** 上次停在哪张图。sentence 是现在的进度 */
export function lastPictureOf(bookId: string, sentence: string | null): PicturePlace | null {
  const found = find(readAll(), bookId)
  return found && found.sentence === sentence ? { chapter: found.chapter, block: found.block } : null
}

/** 记下停在哪张图。place 是 null：眼前有字了，以进度为准 */
export function keepLastPicture(bookId: string, sentence: string | null, place: PicturePlace | null): void {
  const all = readAll()
  const old = find(all, bookId)
  if (place ? old?.chapter === place.chapter && old.block === place.block && old.sentence === sentence : !old) return
  const rest = all.filter(([id]) => id !== bookId)
  try {
    localStorage.setItem(KEY, JSON.stringify(place ? [[bookId, { ...place, sentence }], ...rest].slice(0, KEPT) : rest))
  } catch {
    // 存不下就算了，下次打开时回到最近读过的那一句
  }
}
