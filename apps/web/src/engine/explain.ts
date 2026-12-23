import type { LookupResult } from '@yuibook/shared'

export type ExplainError = 'explain.notConnected' | 'explain.failed' | 'explain.busy'
export interface ExplainRequest {
  text: string
  image: Blob | null
  preview: string | null
}
/** 接 AI 的位置。第 7 步换成真的，画面不用改 */
export interface Explainer {
  explain(request: ExplainRequest): Promise<{ result: LookupResult } | { error: ExplainError }>
  ask(about: { query: string; meaning: string; lang: string }, question: string): Promise<{ text: string } | { error: ExplainError }>
}
let current: Explainer = {
  explain: async () => ({ error: 'explain.notConnected' }),
  ask: async () => ({ error: 'explain.notConnected' }),
}
export const connectExplainer = (e: Explainer): void => {
  current = e
}
export const explain: Explainer['explain'] = (r) => current.explain(r).catch(() => ({ error: 'explain.failed' }))
export const askAbout: Explainer['ask'] = (about, q) => current.ask(about, q).catch(() => ({ error: 'explain.failed' }))
