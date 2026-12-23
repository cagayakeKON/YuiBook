/** 分词的结果：位置、原形、读音、词性。只在导入时用，所以不放在 index.ts 里 */
export type Range = [number, number]
export interface Ruby {
  at: Range
  value: string
}
/** 一句话，和原书印在上面的注音 */
export interface Line {
  text: string
  ruby: Ruby[]
}
/** 词性用通用代码（UPOS），和 packages/shared 的 textWord 一样 */
export interface Analyzed {
  at: Range
  lemma: string
  reading?: string
  lemmaReading?: string
  /** 分词器给的读音，和采用的读音不一样时才有 */
  dictionaryReading?: string
  pos: 'NOUN' | 'PRON' | 'PROPN' | 'VERB' | 'AUX' | 'ADJ' | 'ADV' | 'CCONJ' | 'SCONJ' | 'INTJ' | 'ADP' | 'PART' | 'DET' | 'NUM' | 'X'
  type?: string
  form?: string[]
}
export interface Analyzer {
  /** 先看完整本：书里自己注过音的人名，后面没注音的地方也用同样的读法 */
  learn(lines: Line[]): void
  words(line: Line): Analyzed[]
}
/** 词典切出来的一小块 */
export interface Morpheme {
  surface: string
  unknown: boolean
  /** IPADIC 的九项：词性四项、活用型、活用形、原形、读音、发音 */
  details: string[]
}
/** 加进词典的词 */
export interface Entry {
  surface: string
  kind: '人名' | '名詞'
  reading: string
}
export interface Dictionary {
  cut(text: string): Morpheme[]
  /** 加了这些词的新词典 */
  extend(entries: Entry[]): Dictionary
}
