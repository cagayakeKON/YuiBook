import type { Prompt } from './prompt.ts'

/**
 * 重新切词要的回答格式多套了一层，有的供应商不收，整个请求都被退回。
 * 哪些模型不收，这次打开应用期间记着，以后直接用不带重新切词的那一份：解释照常有，只是不修切错的地方。
 */
const refusing = new Set<string>()
export const isSimplified = (model: string): boolean => refusing.has(model)
export const simplify = (model: string): void => void refusing.add(model)
export const promptFor = (model: string, prompt: Prompt): Prompt => (prompt.simpler && refusing.has(model) ? prompt.simpler : prompt)
