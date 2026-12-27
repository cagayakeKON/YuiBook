import { type FavoriteRecord, imageFiles } from '@yuibook/shared'
import type { DataState } from '../store.ts'

/** 撤销栈中还有引用的图片仍受保护。多次删除同一张图时分别释放。 */
const retained = new Set<Set<string>>()
export function holdPictures(records: FavoriteRecord[]) {
  const paths = new Set(records.flatMap(imageFiles))
  if (paths.size) retained.add(paths)
  return () => {
    retained.delete(paths)
  }
}
export function cleanablePictures(state: DataState, paths: Iterable<string>) {
  const used = new Set<string>()
  for (const f of state.records.favorites.values()) for (const ref of imageFiles(f)) used.add(ref)
  for (const group of retained) for (const ref of group) used.add(ref)
  return [...new Set(paths)].filter((path) => !used.has('answer:' + path))
}
