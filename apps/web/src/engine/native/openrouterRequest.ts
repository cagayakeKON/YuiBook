import { language } from '@yuibook/languages'
import type { NativeAiBatchItem } from '../../platform/index.ts'
import { type Batch, explainPrompt } from '../explain/prompt.ts'
import { promptFor } from '../explain/simpler.ts'
import { MODELS } from '../models.ts'
import { digestStrings, type SerializableExplainItem, toExplainBatch } from './types.ts'

/**
 * 与 Web 端 engine/openrouter/chat.ts 完全一致的 OpenRouter chat 请求体构造：
 * - 携带 strict JSON Schema `response_format`
 * - 弹性档使用 `service_tier: 'flex'`（而非错误的 provider.sort）
 * - 携带 `provider: { data_collection: 'deny', require_parameters: true }`
 * - 原生批次走非流式完整 JSON 落盘（`stream: false`）
 */
export function buildOpenRouterChatBody(params: { model: string; batch: Batch; pace: 'flex' | 'fast'; effort?: string | null; most?: number | null }): string {
  const prompt = promptFor(params.model, explainPrompt(params.batch))
  const known = MODELS.text.suggested.find((m) => m.id === params.model)
  const effort = params.effort !== undefined ? params.effort : known ? 'low' : null
  const most = params.most ?? null
  return JSON.stringify({
    model: params.model,
    stream: false,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: [{ type: 'text', text: prompt.user }] },
    ],
    ...(prompt.format ? { response_format: { type: 'json_schema', json_schema: { name: prompt.format.name, strict: true, schema: prompt.format.schema } } } : {}),
    ...(most ? { max_tokens: most } : {}),
    ...(effort ? { reasoning: { effort } } : {}),
    ...(params.pace === 'flex' ? { service_tier: 'flex' } : {}),
    provider: { data_collection: 'deny', require_parameters: true },
  })
}

export function buildNativeExplainRequestItem(meta: SerializableExplainItem): NativeAiBatchItem {
  const body = buildOpenRouterChatBody({ model: meta.model, batch: toExplainBatch(meta), pace: meta.pace })
  return {
    itemId: meta.itemId,
    service: 'openrouter',
    operation: 'chat',
    contentType: 'application/json',
    body,
    isBinary: false,
    inputDigest: digestStrings([meta.model, meta.pace, body, ...meta.keys]),
  }
}

/**
 * 与 Web 端 engine/openrouter/speak.ts 一致的 OpenRouter speech 请求体构造：
 * - 透传对应语言的 `instructions` 风格
 * - 按模型能力选择 `wav`（Google Gemini）或 `pcm`
 */
export function speechResponseFormatOf(model: string): 'wav' | 'pcm' {
  return model.startsWith('google/') ? 'wav' : 'pcm'
}

export function speechStyleOf(lang: string): string {
  return language(lang).speech.style
}

export function buildOpenRouterSpeechBody(params: { model: string; voice: string; text: string; style: string }): string {
  return JSON.stringify({
    model: params.model,
    voice: params.voice,
    input: params.text,
    instructions: params.style,
    response_format: speechResponseFormatOf(params.model),
  })
}

export function buildNativeSpeechRequestItem(itemId: string, params: { model: string; voice: string; text: string; lang: string }): NativeAiBatchItem {
  const style = speechStyleOf(params.lang)
  const body = buildOpenRouterSpeechBody({ model: params.model, voice: params.voice, text: params.text, style })
  return {
    itemId,
    service: 'openrouter',
    operation: 'speech',
    contentType: 'application/json',
    body,
    isBinary: true,
    inputDigest: digestStrings([params.model, params.voice, style, params.text]),
  }
}
