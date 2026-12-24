import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { firstDay, ledger, type ModelUse, reportOf, type UsageRow } from '../../data/index.ts'
import { MODELS } from '../../engine/models.ts'
import { catalog } from '../../engine/openrouter/index.ts'
import { handleFailure } from '../../errors.ts'

/** 摘要和详情共用一次订阅。读取失败后重新订阅，不能把失败显示成还没用过。 */
export function useUsage(on = true) {
  const [{ revision, rows, failed, now }, set] = useState<{ revision: number; rows: UsageRow[] | null; failed: boolean; now: number }>({ revision: 0, rows: null, failed: false, now: Date.now() })
  useEffect(() => {
    if (!on) return
    let active = true
    const fail = (cause?: unknown) => {
      if (!active) return
      handleFailure(cause, { area: 'settings', level: 'warning', code: 'storage.read', visible: true })
      set({ revision, rows: null, failed: true, now: Date.now() })
    }
    let stop: (() => void) | undefined
    try {
      stop = ledger.watch(
        firstDay(Date.now()),
        (rows) => {
          if (active) set({ revision, rows, failed: false, now: Date.now() })
        },
        fail,
      )
    } catch (error) {
      fail(error)
    }
    return () => {
      active = false
      stop?.()
    }
  }, [on, revision])
  const spent = useMemo(() => {
    if (!rows?.length) return null
    return reportOf(rows, { span: 'month', by: 'money', slot: null, use: null, now }).total.cost
  }, [rows, now])
  return { now, rows, spent, failed, retry: () => set((old) => ({ revision: old.revision + 1, rows: null, failed: false, now: Date.now() })) }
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
