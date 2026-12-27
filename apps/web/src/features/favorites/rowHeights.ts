/** 行高前缀和。只改测到的几行，快速滚动时无需从第一行逐个累加。 */
export class RowHeights {
  private readonly sums: Float64Array
  private readonly heights: Float64Array
  constructor(estimates: number[]) {
    this.sums = new Float64Array(estimates.length + 1)
    this.heights = Float64Array.from(estimates)
    for (let i = 1; i < this.sums.length; i++) {
      this.sums[i] = (this.sums[i] ?? 0) + (estimates[i - 1] ?? 0)
      const parent = i + (i & -i)
      if (parent < this.sums.length) this.sums[parent] = (this.sums[parent] ?? 0) + (this.sums[i] ?? 0)
    }
  }
  measure(row: number, height: number): number {
    const old = this.heights[row]
    if (old === undefined || height <= 0 || Math.abs(old - height) < 0.1) return 0
    const delta = height - old
    this.heights[row] = height
    for (let i = row + 1; i < this.sums.length; i += i & -i) this.sums[i] = (this.sums[i] ?? 0) + delta
    return delta
  }
  top(row: number): number {
    let y = 0
    for (let i = Math.min(row, this.heights.length); i > 0; i -= i & -i) y += this.sums[i] ?? 0
    return y
  }
  at(y: number): number {
    let index = 0
    for (let bit = 2 ** Math.floor(Math.log2(this.heights.length)); bit > 0; bit >>= 1) {
      const next = index + bit
      const sum = this.sums[next]
      if (sum !== undefined && sum <= y) {
        y -= sum
        index = next
      }
    }
    return Math.min(index, this.heights.length - 1)
  }
  range(y: number, height: number) {
    const buffer = Math.max(360, height)
    return { first: Math.max(0, this.at(y - buffer)), end: Math.min(this.heights.length, this.at(y + height + buffer) + 1) }
  }
}
