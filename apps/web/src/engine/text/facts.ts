import { language, openTable, type WordFacts, type WordInBook, type WordTable } from '@yuibook/languages'
import { create } from 'zustand'
import { fallback } from '../../errors.ts'

/** 每种语言的词表：词的种类和重音。和应用放在一起，压缩过，用到时读一次 */
export const useWordTables = create<Record<string, WordTable>>(() => ({}))
const asked = new Map<string, number>()
/** 读完了，或者读过一次没读成 */
const settled = new Set<string>()
/** 词表还在路上：先写出来的种类过一会儿可能要换，重音也还没有 */
export const wordTableComing = (lang: string): boolean => !!language(lang).facts?.file && !useWordTables.getState()[lang] && !settled.has(lang)
/** 没有读成的，过一会儿再试。没有词表只是少几个标签，不打扰用户 */
const AGAIN = 60_000

async function read(file: string): Promise<WordTable> {
  const reply = await fetch(`${import.meta.env?.BASE_URL ?? '/'}${file}`)
  if (!reply.ok || !reply.body) throw new Error('words.load')
  return openTable(await new Response(reply.body.pipeThrough(new DecompressionStream('gzip'))).text())
}
/** 现在就要知道的，词表没有读进来就按没有算 */
export const wordFacts = (lang: string, word: WordInBook): WordFacts => language(lang).facts?.of(word, useWordTables.getState()[lang] ?? null) ?? {}
/** 开书时先叫一次，点一句的时候就已经有了 */
export async function loadWordTable(lang: string): Promise<void> {
  const file = language(lang).facts?.file
  if (!file || useWordTables.getState()[lang] || Date.now() - (asked.get(lang) ?? Number.NEGATIVE_INFINITY) < AGAIN) return
  asked.set(lang, Date.now())
  const table = await fallback(read(file), null, { area: 'reader', level: 'warning', code: 'words.load' })
  settled.add(lang)
  if (table) useWordTables.setState({ [lang]: table })
}
