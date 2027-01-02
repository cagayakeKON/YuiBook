/** 一个录音文件。切的时候只搬动里面现成的小块，不解码也不重新压缩，所以不用把整个文件读进内存 */
export interface Cutter {
  /**
   * 切出第 from 秒到第 to 秒。at 是切出来的第一个音真正在录音的第几秒。next 是后面从第几秒接着切，null 是到头了。
   * playing 是切出来直接交给播放器的，要写明开头跳过多少
   */
  cut(from: number, to: number, playing?: boolean): Promise<{ sound: Blob; at: number; next: number | null }>
}
/** 读文件的一小段 */
export async function read(file: Blob, from: number, to: number): Promise<DataView<ArrayBuffer>> {
  return new DataView(await file.slice(Math.max(0, from), Math.min(file.size, to)).arrayBuffer())
}
export const nameAt = (v: DataView, at: number): string => (at + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)) : '')
/** 这种录音切不了 */
export const unsupported = (): Error => new Error('align.format')
/** 在由小到大的一列数里，最后一个不超过 x 的在第几个 */
export function lastUpTo(list: ArrayLike<number>, x: number): number {
  let [lo, hi] = [0, list.length]
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((list[mid] as number) <= x) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
