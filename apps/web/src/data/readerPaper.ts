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

export const readerPaper = paperPreference(() => localStorage)
