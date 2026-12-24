import type { Dictionary, Entry, Morpheme } from './types.ts'

/** 词典包里的九个文件，按程序要的顺序 */
export const DICTIONARY_FILES = ['metadata.json', 'dict.trie', 'dict.valsidx', 'dict.vals', 'dict.wordsidx', 'dict.words', 'matrix.mtx', 'char_def.bin', 'unk.bin'] as const

/** lindera-wasm 里用到的部分。程序由外面加载，浏览器和测试的加载方法不一样 */
export interface Lindera {
  Mode: { normal(): object }
  TokenizerBuilder: new () => Builder
  loadDictionaryFromBytes(...files: Uint8Array[]): object
  loadUserDictionaryFromBytesFor(csv: Uint8Array, dictionary: object): object
}
interface Builder {
  setDictionaryInstance(dictionary: object): unknown
  setUserDictionaryInstance(dictionary: object): unknown
  setMode(mode: object): unknown
  build(): { tokenize(text: string): { surface: string; isUnknown: boolean; details: string[] }[] }
}

const field = (value: string) => (/[,"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)
export function openDictionary(lindera: Lindera, read: (name: string) => Uint8Array): Dictionary {
  const system = lindera.loadDictionaryFromBytes(...DICTIONARY_FILES.map(read))
  const build = (entries: Entry[]): Dictionary => {
    const builder = new lindera.TokenizerBuilder()
    builder.setDictionaryInstance(system)
    if (entries.length) builder.setUserDictionaryInstance(lindera.loadUserDictionaryFromBytesFor(new TextEncoder().encode(entries.map((e) => [e.surface, e.kind, e.reading].map(field).join(',')).join('\n')), system))
    builder.setMode(lindera.Mode.normal())
    const tokenizer = builder.build()
    return {
      cut: (text) => tokenizer.tokenize(text).map((t): Morpheme => ({ surface: t.surface, unknown: t.isUnknown, details: t.details })),
      extend: build,
    }
  }
  return build([])
}
