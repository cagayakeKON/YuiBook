import { z } from 'zod'
import { createStore, type StoreApi } from 'zustand/vanilla'
import type { ModelUse } from '../../data/settings.ts'
import { type KeyProblem, knock } from '../keys.ts'
import type { Price } from '../models.ts'

/** OpenRouter 现在有的一个模型 */
export interface Listed {
  id: string
  name: string
  price: Price | null
  /** 能看图片。查询图片时要用 */
  sees: boolean
  /** 哪一天停用，没有写就是 null */
  ends: string | null
  /** 朗读的模型有哪几种声音 */
  voices: readonly string[]
}
export interface Catalog {
  state: 'none' | 'loading' | 'ready' | 'failed'
  problem: KeyProblem | null
  /** 能选的，新的在前 */
  models: Listed[]
  /** 它有的全部编号，用来看选了的还在不在 */
  all: ReadonlySet<string>
}
export type Listable = Exclude<ModelUse, 'hear'>

const model = z.object({
  id: z.string(),
  name: z.string(),
  created: z.number(),
  architecture: z.object({ input_modalities: z.array(z.string()), output_modalities: z.array(z.string()) }),
  pricing: z.object({ prompt: z.coerce.number(), completion: z.coerce.number(), request: z.coerce.number().optional() }),
  supported_parameters: z.array(z.string()).nullish(),
  supported_voices: z.array(z.string()).nullish(),
  expiration_date: z.string().nullish(),
})
type Raw = z.infer<typeof model>
const list = z.object({ data: z.array(z.unknown()) })

/** 解析要固定的格式，朗读要能选声音。批量、免费的变体和“最新版”这种会自己变的都不要 */
const FITS: Record<Listable, (m: Raw) => boolean> = {
  text: (m) => m.architecture.output_modalities.join() === 'text' && !!m.supported_parameters?.includes('structured_outputs'),
  speech: (m) => !!m.supported_voices?.length,
  decide: (m) => m.architecture.output_modalities.includes('decisions'),
}
const plain = (id: string) => !id.startsWith('~') && !id.includes(':')

export function readCatalog(use: Listable, body: unknown, today: string): Pick<Catalog, 'models' | 'all'> | null {
  const found = list.safeParse(body)
  if (!found.success) return null
  // 有一个看不懂，不影响别的
  const raw = found.data.data.flatMap((m) => {
    const one = model.safeParse(m)
    return one.success ? [one.data] : []
  })
  if (!raw.length) return null
  const models = raw
    .filter((m) => plain(m.id) && m.pricing.prompt >= 0 && FITS[use](m) && !(m.expiration_date && m.expiration_date <= today))
    .sort((a, b) => b.created - a.created)
    .map((m) => ({
      id: m.id,
      name: m.name,
      // 按次收费的，每个 token 的价格是 0，不能当成免费
      price: m.pricing.request ? null : { input: m.pricing.prompt, output: m.pricing.completion },
      sees: m.architecture.input_modalities.includes('image'),
      ends: m.expiration_date ?? null,
      voices: m.supported_voices ?? [],
    }))
  return { models, all: new Set(raw.map((m) => m.id)) }
}

/** 不能让它按“能固定格式”来筛：那样回的是半价档的价格，再按弹性档减半就算错了 */
const KIND: Record<Listable, string> = { text: 'text', speech: 'speech', decide: 'decisions' }
const empty = (): StoreApi<Catalog> => createStore<Catalog>(() => ({ state: 'none', problem: null, models: [], all: new Set() }))
export const catalog: Record<Listable, StoreApi<Catalog>> = { text: empty(), speech: empty(), decide: empty() }

/** 取一次，用到关掉应用为止。不用密钥，也不告诉对方任何事 */
export async function loadCatalog(use: Listable): Promise<void> {
  const it = catalog[use]
  const { state } = it.getState()
  if (state === 'loading' || state === 'ready') return
  it.setState({ state: 'loading', problem: null })
  const r = await knock(`https://openrouter.ai/api/v1/models?output_modalities=${KIND[use]}`)
  if (typeof r === 'string') return it.setState({ state: 'failed', problem: r })
  const found = readCatalog(use, await r.json().catch(() => null), new Date().toISOString().slice(0, 10))
  it.setState(found ? { state: 'ready', ...found } : { state: 'failed', problem: 'busy' })
}
