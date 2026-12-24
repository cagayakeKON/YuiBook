import { type ModelChoice, type ModelUse, setSettings, useSettings } from '../data/settings.ts'

/**
 * 四件事各用哪个模型，只在这里定。每件事的第一个是默认的，用户不选也能用。
 * 模型会下线，换默认的只改这里。
 */
export interface Suggested extends ModelChoice {
  /** 一句话说它和别的差在哪里，文字在 settings.json 的 models.note */
  note?: 'device' | 'balanced' | 'cheap' | 'strong' | 'manyLines' | 'longText' | 'cheaper' | 'proven' | 'older'
  /** 整章解析时能用半价的弹性档 */
  flex?: true
  /** 查不到价格的，写死每小时多少美元 */
  perHour?: number
}
/** 不用 AI，用设备自己的声音朗读。名字要翻译，所以在 settings.json 的 models.system */
export const SYSTEM_VOICE = 'system'
interface Use {
  service: 'openrouter' | 'deepgram'
  suggested: readonly [Suggested, ...Suggested[]]
}
export const MODELS: Record<ModelUse, Use> = {
  text: {
    service: 'openrouter',
    suggested: [
      { id: 'google/gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', note: 'balanced', flex: true },
      { id: 'google/gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', note: 'cheap', flex: true },
      { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', note: 'strong', flex: true },
    ],
  },
  speech: {
    service: 'openrouter',
    suggested: [
      { id: 'google/gemini-3.8-flash-lite-tts', name: 'Gemini 3.8 Flash-Lite TTS', note: 'manyLines' },
      { id: 'google/gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS', note: 'longText' },
      { id: SYSTEM_VOICE, name: '', note: 'device', perHour: 0 },
    ],
  },
  // 对齐要每个词的时间。OpenRouter 上只有一部分给，也没有写明是哪些，所以只列 Deepgram 的
  hear: {
    service: 'deepgram',
    suggested: [
      { id: 'nova-3', name: 'Nova-3', note: 'proven', perHour: 0.26 },
      { id: 'nova-2', name: 'Nova-2', note: 'older' },
    ],
  },
  decide: {
    service: 'openrouter',
    suggested: [
      { id: 'google/gemini-decision-2', name: 'Gemini Decision 2' },
      { id: 'typesafe/jev-1.16', name: 'Jev 1.16', note: 'cheaper' },
    ],
  },
}
export const USES = Object.keys(MODELS) as ModelUse[]

export const modelName = ({ id, name }: ModelChoice, system: string): string => (id === SYSTEM_VOICE ? system : name)
export const defaultModel = (use: ModelUse): Suggested => MODELS[use].suggested[0]
export const chosenModel = (use: ModelUse, models: Partial<Record<ModelUse, ModelChoice>>): ModelChoice => models[use] ?? defaultModel(use)
/** 发请求时用哪个 */
export const modelFor = (use: ModelUse): ModelChoice => chosenModel(use, useSettings.getState().models)
/** 选回默认的就不记了，以后跟着默认的走 */
export function chooseModel(use: ModelUse, { id, name }: ModelChoice): void {
  const { [use]: _, ...rest } = useSettings.getState().models
  setSettings({ models: id === defaultModel(use).id ? rest : { ...rest, [use]: { id, name } } })
}

/** 每个 token 多少美元 */
export interface Price {
  input: number
  output: number
}
/** 文字大约几个 token：英文四个字母算一个，别的一个字算一个 */
export const tokensOf = (text: string): number => Math.ceil([...text].reduce((n, c) => n + (c < '\u0080' ? 0.25 : 1), 0))
export type Cost = { per: 'book' | 'hour' | 'million'; dollars: number }
/** 解释一个字大约要送去几个 token、写回来几个。2026-12-23 用示例书量的，没有算思考 */
export const PER_LETTER = { input: 7, output: 7.1 }
/** 一本十万字的小说 */
const BOOK_LETTERS = 100_000
/** Gemini 的声音，1 秒 25 个 token */
const HOUR_TOKENS = 90_000
/** 大约多少钱。算不出来的不写，不猜 */
export function costOf(use: ModelUse, id: string, price: Price | null): Cost | null {
  const known = MODELS[use].suggested.find((m) => m.id === id)
  if (known?.perHour !== undefined) return { per: 'hour', dollars: known.perHour }
  if (!price) return null
  if (use === 'text') return { per: 'book', dollars: (price.input * PER_LETTER.input + price.output * PER_LETTER.output) * BOOK_LETTERS * (known?.flex ? 0.5 : 1) }
  if (use === 'decide') return { per: 'million', dollars: price.input * 1_000_000 }
  return use === 'speech' && id.startsWith('google/') && price.output > 0 ? { per: 'hour', dollars: price.output * HOUR_TOKENS } : null
}
