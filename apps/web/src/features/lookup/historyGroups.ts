import type { LookupRecord } from '@yuibook/shared'

export interface HistoryGroup {
  key: string
  label: string
  items: LookupRecord[]
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** 按实际查询日期分组；今天和昨天使用相对名称，较早日期用 Intl 格式化，缺时间单列 */
export function groupHistoryByDate(items: LookupRecord[], labels: { today: string; yesterday: string; undated: string; locale: string }, now = new Date()): HistoryGroup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const todayId = dayKey(today)
  const yesterdayId = dayKey(yesterday)
  const groups = new Map<string, HistoryGroup>()
  const sameYearFmt = new Intl.DateTimeFormat(labels.locale, { month: 'short', day: 'numeric' })
  const fullFmt = new Intl.DateTimeFormat(labels.locale, { year: 'numeric', month: 'short', day: 'numeric' })

  for (const item of items) {
    let key = 'undated'
    let label = labels.undated
    if (item.lookedAt) {
      const d = new Date(item.lookedAt)
      if (!Number.isNaN(d.getTime())) {
        key = dayKey(d)
        if (key === todayId) label = labels.today
        else if (key === yesterdayId) label = labels.yesterday
        else label = d.getFullYear() === today.getFullYear() ? sameYearFmt.format(d) : fullFmt.format(d)
      }
    }
    const existing = groups.get(key)
    if (existing) existing.items.push(item)
    else groups.set(key, { key, label, items: [item] })
  }
  return [...groups.values()]
}
