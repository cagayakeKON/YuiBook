import type { ModelUse } from '../settings.ts'
import { dayOf, type Spent, sumOf, type UsageRow } from './index.ts'

/** 按金额看，还是按 token 看。两种差很多，不放在一起 */
export type Measure = 'money' | 'tokens'
/** 7 天、30 天、12 个月 */
export const SPANS = ['week', 'month', 'year'] as const
export type Span = (typeof SPANS)[number]
/** 图里从下往上的顺序。颜色跟着用途走，不跟着大小走 */
export const PARTS = ['speech', 'hear', 'text', 'decide'] as const satisfies readonly ModelUse[]

/** 语音识别按时长收钱，没有 token */
export const measureOf = (s: Pick<Spent, 'cost' | 'input' | 'output'>, by: Measure): number => (by === 'money' ? s.cost : s.input + s.output)

/** 图里的每一根：一天，或者一个月。编号是日期的开头 */
export function slotsOf(span: Span, now: number): string[] {
  const d = new Date(now)
  if (span === 'year') return Array.from({ length: 12 }, (_, i) => dayOf(new Date(d.getFullYear(), d.getMonth() - 11 + i, 1).getTime()).slice(0, 7))
  const count = span === 'week' ? 7 : 30
  return Array.from({ length: count }, (_, i) => dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - count + 1 + i).getTime()))
}
/** 一根柱子是哪一天。一个月的取第一天 */
export const dateOf = (slot: string): Date => {
  const [y = 0, m = 1, d = 1] = slot.split('-').map(Number)
  return new Date(y, m - 1, d)
}
/** 从哪一天起的才用得着：12 个月以前的第一天 */
export const firstDay = (now: number): string => `${slotsOf('year', now)[0]}-01`
export const monthOf = (now: number): string => dayOf(now).slice(0, 7)

export interface Report {
  slots: string[]
  /** 每种用途在每一根里是多少 */
  parts: Record<ModelUse, number[]>
  /** 选中的那一根，或者整段时间里，每种用途一共多少。不受“只看这一种”影响 */
  uses: Record<ModelUse, Spent>
  total: Spent
  models: ({ use: ModelUse; model: string } & Spent)[]
  /** bookId 是 null 的，是单词和查询 */
  books: ({ bookId: string | null } & Spent)[]
}
export interface Look {
  span: Span
  by: Measure
  /** 只看这一种用途 */
  use: ModelUse | null
  /** 只看这一天，或者这个月 */
  slot: string | null
  now: number
}
/** 从每天的记录里算出画面上的全部数字 */
export function reportOf(rows: readonly UsageRow[], { span, by, use, slot, now }: Look): Report {
  const slots = slotsOf(span, now)
  const place = new Map(slots.map((s, i) => [s, i]))
  const width = slots[0]?.length ?? 0
  const parts = Object.fromEntries(PARTS.map((u) => [u, slots.map(() => 0)])) as Record<ModelUse, number[]>
  const picked: UsageRow[] = []
  for (const row of rows) {
    const id = row.day.slice(0, width)
    const i = place.get(id)
    if (i === undefined) continue
    const part = parts[row.use]
    part[i] = (part[i] ?? 0) + measureOf(row, by)
    if (slot === null || slot === id) picked.push(row)
  }
  const group = <K extends string>(of: (row: UsageRow) => K, list: readonly UsageRow[]) => {
    const all = new Map<K, UsageRow[]>()
    for (const row of list) all.set(of(row), [...(all.get(of(row)) ?? []), row])
    return [...all.values()].map((same) => ({ first: same[0] as UsageRow, sum: sumOf(same) }))
  }
  const shown = use ? picked.filter((r) => r.use === use) : picked
  const most = (a: Spent, b: Spent) => measureOf(b, by) - measureOf(a, by) || b.requests - a.requests
  return {
    slots,
    parts,
    uses: Object.fromEntries(PARTS.map((u) => [u, sumOf(picked.filter((r) => r.use === u))])) as Record<ModelUse, Spent>,
    total: sumOf(shown),
    models: group((r) => `${r.use}|${r.model}`, shown)
      .filter(({ sum }) => sum.requests > 0)
      .map(({ first, sum }) => ({ use: first.use, model: first.model, ...sum }))
      .sort(most),
    books: group((r) => r.bookId ?? '', shown)
      .filter(({ sum }) => measureOf(sum, by) > 0)
      .map(({ first, sum }) => ({ bookId: first.bookId, ...sum }))
      .sort(most),
  }
}
