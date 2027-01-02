import type { Ledger } from '../../data/index.ts'
import { handleFailure } from '../../errors.ts'
import { type Price, tokensOf } from '../models.ts'
import type { Chat, Pace, Told } from '../openrouter/chat.ts'
import { saveLocally } from '../save.ts'
import { codeOf } from '../send.ts'
import type { Prompt } from './prompt.ts'
import { promptFor, simplify } from './simpler.ts'

/** 现在用的文本模型。列表还没有取到时，只知道编号 */
export interface TextModel {
  id: string
  /** 思考最少是哪一档 */
  least: string | null
  capped: boolean
  sees: boolean
  /** 有半价的弹性档 */
  flex: boolean
  price: Price | null
}
export interface AskTools {
  chat(ask: Chat, onText?: (text: string) => void): Promise<Told>
  ledger: Ledger
  model(): Promise<TextModel>
  /** 记了一笔估的，可以去问实际的了 */
  onGuess(): void
}
export interface How {
  onRetry?: Chat['onRetry']
  running?(): boolean
  pace: Pace
  bookId: string | null
  /** 回答大约写多少 token。思考的另外加 */
  about: number
  limit?: number
  images?: readonly string[]
}
export interface Answer extends Pick<Told, 'text' | 'finish'> {
  model: string
  cost: number
}
export type Ask = (prompt: Prompt, how: How, onText?: (text: string) => void) => Promise<Answer>

/** 思考算在写的里面，要给它留地方，不然写到一半就停了 */
const THINKING = 6_000
/** 问一次，花了多少都记下来，不管回答能不能用 */
export const createAsk =
  ({ chat, ledger, model: modelNow, onGuess }: AskTools): Ask =>
  async (whole, { pace, bookId, about, images = [], running, limit, onRetry }, onText) => {
    const model = await modelNow()
    if (images.length && !model.sees) throw new Error('explain.blind')
    const most = limit ?? (model.capped ? THINKING + Math.ceil(about * 3) : null)
    if (running && !running()) throw new Error('stopped')
    const send = (it: Prompt) => chat({ model: model.id, system: it.system, user: [...images.map((image) => ({ image })), { text: it.user }], format: it.format, effort: model.least, most, pace, running, onRetry, ...(limit && { once: true }) }, onText)
    let prompt = promptFor(model.id, whole)
    const told = await send(prompt).catch(async (error: unknown) => {
      const { simpler } = prompt
      if (!simpler || codeOf(error) !== 'openrouter.refused') throw error
      // 多半是不收这个格式。换简单的那一份再问一次，问成了才算
      prompt = simpler
      const again = await send(simpler)
      simplify(model.id)
      handleFailure(error, { area: 'explain', code: 'ai.optional', level: 'warning', recovering: true })
      return again
    })
    const input = tokensOf(prompt.system + prompt.user)
    const output = tokensOf(told.text)
    const half = pace === 'flex' && model.flex ? 0.5 : 1
    const spent = told.spent ?? { input, output, cached: 0, reasoning: 0, cost: model.price ? (input * model.price.input + output * model.price.output) * half : 0, guessed: 1 }
    // 断掉的不知道花了多少，先估一个，过一会儿拿编号去问。
    const later = told.spent || !told.id ? undefined : { id: told.id, sound: '' }
    await saveLocally('usage', async () => {
      await ledger.add({ use: 'text', model: model.id, bookId }, { requests: 1, ...spent }, later)
      if (later) onGuess()
    })
    if (!told.text) throw new Error(told.finish === 'content' ? 'content' : 'openrouter.busy')
    return { text: told.text, finish: told.finish, model: model.id, cost: spent.cost }
  }
