import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import type { ChapterBlock, Sentence } from '../../data/index.ts'
import { agreement, fitBefore, forget, localRange, newLocal, roughRows, setEnd, showing } from './local.ts'
import { type Run, type Start, splitRuns } from './runs.ts'

const LINE = 40
const ROWS = 12
/** 一栏放得下十二行，还剩不到一行 */
const HEIGHT = LINE * ROWS + 25
/** 一份全是字、一共这么多行，从这个高度开始排时停在哪里 */
const flows =
  (lines: number) =>
  (top: number): Start => {
    const total = Math.round(top / LINE) + lines
    const column = Math.ceil(total / ROWS) - 1
    return { column, top: (total - column * ROWS) * LINE }
  }
/** 从左到右、从上到下数的第几行。一栏的最下面和下一栏的顶上是同一个地方 */
const rowAt = ({ column, top }: Start) => column * ROWS + Math.round(top / LINE)

describe('往前补一份', () => {
  test('全是字的一份，正好停在下一份开始的地方，一行不空、一行不叠', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 90 }), fc.integer({ min: -30, max: 30 }), fc.integer({ min: 0, max: ROWS - 1 }), (lines, column, row) => {
        const next = { column, top: row * LINE }
        const fit = fitBefore(next, LINE, HEIGHT, flows(lines))
        expect(fit && rowAt(fit.end)).toBe(rowAt(next))
        expect(fit && rowAt(fit.start) + lines).toBe(rowAt(next))
      }),
    )
  })
  test('有图、有连在一起的行，对不正也不盖住后面，留的空最多不到一栏多一点', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.record({ lines: fc.integer({ min: 1, max: 20 }) }), fc.record({ solid: fc.integer({ min: 1, max: ROWS }) })), { minLength: 1, maxLength: 12 }), fc.integer({ min: -8, max: 8 }), fc.integer({ min: 0, max: ROWS - 1 }), (parts, column, row) => {
        const measure = (top: number): Start => {
          let at = Math.round(top / LINE)
          for (const p of parts) {
            if ('lines' in p) at += p.lines
            else {
              if ((at % ROWS) + p.solid > ROWS) at = Math.ceil(at / ROWS) * ROWS
              at += p.solid
            }
          }
          const c = Math.ceil(at / ROWS) - 1
          return { column: c, top: (at - c * ROWS) * LINE }
        }
        const next = { column, top: row * LINE }
        const fit = fitBefore(next, LINE, HEIGHT, measure)
        if (!fit) throw new Error('应该总能放下')
        expect(rowAt(fit.end)).toBeLessThanOrEqual(rowAt(next))
        expect(rowAt(next) - rowAt(fit.end)).toBeLessThanOrEqual(ROWS)
        // 记下来的开头和结尾，要和真的从那里排一次一样
        const real = measure(fit.start.top)
        expect({ column: real.column + fit.start.column, top: real.top }).toEqual(fit.end)
      }),
    )
  })
  test('量不出来就不放', () => {
    expect(fitBefore({ column: 0, top: 0 }, LINE, HEIGHT, () => undefined)).toBeNull()
  })
})

describe('从中间排起的位置', () => {
  /** 从第 5 份排起，每份 18 行，前后各补几份 */
  const laid = (after: number, before: number) => {
    const local = newLocal(5)
    for (let n = 5; n < 5 + after; n++) {
      const start = local.starts[n] as Start
      const end = flows(18)(start.top)
      setEnd(local, n, { column: end.column + start.column, top: end.top })
    }
    for (let n = 4; n > 4 - before; n--) {
      const fit = fitBefore(local.starts[n + 1] as Start, LINE, HEIGHT, flows(18))
      if (!fit) throw new Error('补不上')
      local.starts[n] = fit.start
      local.ends[n] = fit.end
      local.lo = n
    }
    return local
  }
  test('排起的那一份在第 0 栏的顶上，前面的是负数；前后补了也不挪', () => {
    const local = laid(3, 3)
    expect(local.starts[5]).toEqual({ column: 0, top: 0 })
    expect(rowAt(local.starts[4] as Start)).toBe(-18)
    expect(rowAt(local.starts[2] as Start)).toBe(-54)
    expect([local.lo, local.hi]).toEqual([2, 8])
    // 第 0 栏从顶上开始，前一份不在这一页里；往前一页有两份
    expect(localRange(local, 0, 0)).toEqual({ from: 5, to: 6 })
    expect(localRange(local, -2, -1)).toEqual({ from: 3, to: 5 })
  })
  test('一份停的地方变了，它后面的都重新排，前面的不动', () => {
    const local = laid(4, 2)
    setEnd(local, 6, { column: 2, top: 5 * LINE })
    expect(local.starts[7]).toEqual({ column: 2, top: 5 * LINE })
    expect(local.starts[8]).toBeUndefined()
    expect(local.hi).toBe(7)
    expect(local.lo).toBe(3)
  })
  test('字体到了：眼前的往后丢，前面的往前丢，眼前的第一份不动', () => {
    const after = laid(4, 3)
    forget(after, 6, 5)
    expect([after.lo, after.hi]).toEqual([2, 6])
    expect(after.starts[6]).toBeDefined()
    expect(after.ends[6]).toBeUndefined()
    const before = laid(2, 3)
    forget(before, 3, 5)
    expect([before.lo, before.hi]).toEqual([4, 7])
    expect(before.starts[3]).toBeUndefined()
    expect(before.starts[4]).toBeDefined()
  })
})

describe('换到整章的位置上', () => {
  const full = HEIGHT - LINE + 0.5
  const local = newLocal(5)
  setEnd(local, 5, { column: 1, top: 6 * LINE })
  setEnd(local, 6, { column: 2, top: 12 * LINE })
  const exact = (shift: number, by = 0): (Start | undefined)[] => {
    const out: (Start | undefined)[] = []
    for (const n of [5, 6, 7]) {
      const s = local.starts[n] as Start
      out[n] = { column: s.column + shift, top: s.top + by }
    }
    return out
  }
  test('眼前每一份的高度都一样、差的正好是整页，才换', () => {
    expect(agreement(local, exact(8), 0, 1, full)).toBe(8)
    expect(agreement(local, exact(8), 0, 2, full)).toBe(4)
    expect(agreement(local, exact(7), 0, 2, full)).toBeNull()
    expect(agreement(local, exact(8, LINE), 0, 1, full)).toBeNull()
    expect(agreement(local, [], 0, 1, full)).toBeNull()
  })
  test('从一栏的最下面开始，和从下一栏的顶上开始是一回事', () => {
    const real = exact(8)
    real[5] = { column: 7, top: 12 * LINE }
    expect(agreement(local, real, 0, 1, full)).toBe(8)
  })
})

describe('先画几份', () => {
  const block = (index: number, chars: number): ChapterBlock => ({ key: `text-${index}`, type: 'text', style: 'body', sentences: [{ index, text: '雨'.repeat(chars), marks: [], words: [] } as unknown as Sentence] }) as ChapterBlock
  const blocks = Array.from({ length: 40 }, (_, i) => block(i, 400))
  const runs: Run[] = splitRuns(blocks)
  const rows = roughRows(runs, blocks, { em: 20, rows: ROWS })
  test('一份占几行：全角字算一个，字母算半个，一段至少一行', () => {
    const [first, second] = [runs[1] as Run, blocks[(runs[1] as Run).from + 1]]
    expect(rows(1)).toBe((first.to - first.from) * 20)
    expect(rows(1, second?.type === 'text' ? second.sentences[0]?.index : -1)).toBe(20)
    const latin = [{ ...block(0, 0), sentences: [{ index: 0, text: 'rain '.repeat(8), marks: [], words: [] }] } as unknown as ChapterBlock]
    expect(roughRows(splitRuns(latin), latin, { em: 20, rows: ROWS })(0)).toBe(1)
  })
  test('画到那一句所在的一页排满为止，至少一份，不超过一章', () => {
    expect(showing(() => 30, 4, 0, 20, 24)).toBe(6)
    expect(showing((_, until) => (until === undefined ? 30 : 20), 4, 9, 20, 24)).toBe(5)
    expect(showing(() => 1, 18, 0, 20, 24)).toBe(20)
  })
})
