import { create } from 'zustand'
import { nameHere } from './space.ts'

type Appearance = 'light' | 'dark'
const papers = ['light', 'dark', 'theme', 'white'] as const
export type Paper = (typeof papers)[number]

export function appearance(theme: Appearance | 'system'): Appearance {
  if (theme !== 'system') return theme
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 按账号只存在本机。每次开书重新读，其他标签页的选择也能生效。 */
export function paperPreference(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const key = nameHere('yuibook.readerPaper')
  let memory: string | null = null
  let memoryOnly = false
  function store(value: string | null) {
    memory = value
    try {
      if (value === null) storage().removeItem(key)
      else storage().setItem(key, value)
      memoryOnly = false
    } catch {
      memoryOnly = true
    }
  }
  return {
    current(app: Appearance): Paper {
      if (!memoryOnly) {
        try {
          memory = storage().getItem(key)
        } catch {
          memoryOnly = true
        }
      }
      const chosen = papers.find((paper) => memory === `${app}/${paper}`)
      if (chosen) return chosen
      if (memory !== null) store(null)
      return app
    },
    choose(paper: Paper, app: Appearance) {
      store(`${app}/${paper}`)
    },
  }
}

/** 和纸色一样按本机账号保存。应用明暗变化只重置纸色。 */
export function layerPreference(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
  const key = nameHere('yuibook.readerLayers')
  let memory: string | undefined
  return {
    current() {
      let saved = memory
      try {
        saved ??= storage().getItem(key) ?? ''
      } catch {
        /* 无法读取时使用本次选择 */
      }
      return { analysis: saved === 'analysis' || saved === 'both', dialogs: saved === 'dialogs' || saved === 'both' }
    },
    choose({ analysis, dialogs }: { analysis: boolean; dialogs: boolean }) {
      const value = analysis ? (dialogs ? 'both' : 'analysis') : dialogs ? 'dialogs' : 'none'
      try {
        storage().setItem(key, value)
        memory = undefined
      } catch {
        memory = value
      }
    },
  }
}
export const readerLayers = layerPreference(() => localStorage)
export const readerPaper = paperPreference(() => localStorage)

const immersiveKey = nameHere('yuibook.readerImmersive')
export const useReaderImmersive = create<boolean>(() => {
  try {
    return localStorage.getItem(immersiveKey) === '1'
  } catch {
    return false
  }
})
export function chooseReaderImmersive(hidden: boolean): void {
  useReaderImmersive.setState(hidden)
  try {
    localStorage.setItem(immersiveKey, hidden ? '1' : '0')
  } catch {
    // 存储不可用时本次仍能切换。
  }
}
