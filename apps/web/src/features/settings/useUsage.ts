import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { firstDay, ledger, type ModelUse, monthOf, sumOf, type UsageRow } from '../../data/index.ts'
import { MODELS } from '../../engine/models.ts'
import { catalog } from '../../engine/openrouter/index.ts'

/** 12 个月里每天的记录，一边用一边变。null 是还没有读出来 */
export function useUsage(on = true): UsageRow[] | null {
  const [rows, setRows] = useState<UsageRow[] | null>(null)
  useEffect(() => (on ? ledger.watch(firstDay(Date.now()), setRows) : undefined), [on])
  return rows
}
/** 这个月花了多少。没有用过是 null */
export function useMonth(on: boolean): number | null {
  const rows = useUsage(on)
  return useMemo(() => {
    if (!rows?.length) return null
    const month = monthOf(Date.now())
    return sumOf(rows.filter((r) => r.day.startsWith(month))).cost
  }, [rows])
}
/** 模型写给人看的名字。以前用过、现在列表里没有的，写它的编号 */
export function useModelName(): (use: ModelUse, id: string) => string {
  const lists = { text: useStore(catalog.text), speech: useStore(catalog.speech), decide: useStore(catalog.decide) }
  return (use, id) => MODELS[use].suggested.find((m) => m.id === id)?.name || (use !== 'hear' && lists[use].models.find((m) => m.id === id)?.name) || id
}
/** 数字和日期的写法，跟着界面语言 */
export function useNumbers() {
  const { t, i18n } = useTranslation('settings')
  const lang = i18n.language
  return useMemo(() => {
    const locale = Intl.getCanonicalLocales(lang.replace(/[^a-zA-Z-].*$/, '')).at(0) ?? 'en'
    const short = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    const full = new Intl.NumberFormat(locale)
    const day = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' })
    const month = new Intl.DateTimeFormat(locale, { month: 'short' })
    return {
      money: (cost: number) => t('usage.dollars', { cost }),
      /** 图旁边的刻度，不要多余的 0 */
      scale: (cost: number) => t('usage.dollarsShort', { cost }),
      /** 正文、卡片、表格里都写全，每三位一个逗号。只有图旁边的刻度写短的 */
      full: (n: number) => full.format(n),
      short: (n: number) => short.format(n),
      tick: (date: Date, monthly: boolean) => (monthly ? month : day).format(date),
      title: (date: Date, monthly: boolean) => t(monthly ? 'usage.monthTitle' : 'usage.day', { date }),
    }
  }, [lang, t])
}
