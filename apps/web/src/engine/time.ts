const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
/** 196.3 → 3:16，25800 → 7:10:00 */
export const clock = (s: number): string => (s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two((s % 3600) / 60)}:${two(s % 60)}`)
/** 校对时要看到零点几秒 */
export const clockTenths = (s: number): string => {
  const n = Math.round(s * 10)
  return `${Math.floor(n / 600)}:${((n % 600) / 10).toFixed(1).padStart(4, '0')}`
}
type Times = { starts: readonly number[]; duration: number }

/** 整份录音共用文件时间。只有按章生成的朗读才从本章开头计时。 */
export function playbackRange(time: Times, chapter?: { from: number; count: number }) {
  const first = chapter?.from ?? 0
  const count = chapter?.count ?? time.starts.length
  const start = first === 0 ? 0 : (time.starts[first] ?? 0)
  const end = time.starts[first + count] ?? time.duration
  return { first, count, start, end }
}

/** 时间轴最多画这么多段，再多就细得看不见、点不到 */
const MOST = 240
/** 从第 first 句开始的 count 句，画成一段一段。句子太多时，相邻的几句合成差不多一样长的一段 */
export function barsOf({ starts, duration }: Times, first: number, count: number, width = Infinity): { from: number; to: number }[] {
  const end = first + count
  const limit = Math.min(MOST, Math.max(1, Math.floor(width / 4)))
  if (count <= limit) return Array.from({ length: count }, (_, i) => ({ from: first + i, to: first + i + 1 }))
  const length = ((starts[end] ?? duration) - (starts[first] ?? 0)) / Math.max(1, limit - 1)
  const out: { from: number; to: number }[] = []
  let from = first
  for (let to = first + 1; to <= end; to++) {
    if (to < end && (out.length + 1 >= limit || (starts[to] ?? 0) - (starts[from] ?? 0) < length)) continue
    out.push({ from, to })
    from = to
  }
  return out
}
