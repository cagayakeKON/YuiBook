import type { WordTable } from './facts/table.ts'

/** 书的一种语言。所有和语言有关的差别都在这里，别处不判断是哪种语言 */
export interface Language {
  code: string
  /** 句子和单词之间的空格 */
  space: '' | ' '
  /** 书的字体 */
  font: 'mincho' | 'literata'
  /** 封面和扉页上的书名竖排 */
  verticalTitle: boolean
  /** 读音写在字的上面（假名），不然写在后面（音标） */
  readingAbove: boolean
  /** 两端对齐，段首空一个字 */
  justify: boolean
  /** 版心一行大约多少个全角字宽 */
  lineWidth: { wide: number; narrow: number }
  /** 设置字号时用来预览的字 */
  sample: string
  /** 这段文字像不像这种语言，0 到 1 */
  detect(text: string): number
  /** 一大段文字里有多少是这种语言，0 到 1。导入时用来猜，夹着几句别的语言不影响 */
  share(text: string): number
  /** 分句：接起来和原文一字不差（只去掉句子之间的空白） */
  sentences(paragraph: string): string[]
  /** 分词，返回每个词在句子里的位置 */
  words(sentence: string): [number, number][]
  /** 读音只标在汉字上：敷いて + しいて → 敷(し) + いて */
  ruby(text: string, reading: string): { text: string; reading?: string }[]
  /** 识别录音时用的代码，和要不要把数字、日期写整齐。没有写的语言不能用 AI 对齐 */
  hearing?: { code: string; tidy: boolean }
  /** 念一遍大约几秒 */
  seconds(text: string): number
  /** 用 AI 朗读时的差别 */
  speech: {
    /** 告诉模型怎么念。写得越长，声音越容易变，所以只有很短的一句，也不要常改 */
    style: string
    /** 先统一写法，再看两个单词是不是同一个 */
    plain(text: string): string
    /** 选声音时试听的一句 */
    trial: string
    /** 读音能不能直接送去念。假名能，音标不能 */
    sayable: boolean
  }
  /** 请 AI 解释这种语言的书时的差别 */
  explain: {
    /** 英语里叫什么，写在提示词里 */
    name: string
    /** 这种语言才有的要求，英语写 */
    notes: string
    /** 读音怎么写，英语写 */
    reading: string
    /** 哪些字算一个词，英语写。AI 重新切词时照这个切，和分词的切法才一致 */
    cutting: string
    /** 紧跟在动词、形容词后面的这几个字，是不是它的词尾，不算另一个词。before 是再前面那一截。助动词不用问 */
    attached?(text: string, before: string): boolean
    /** 选模型时拿来试的一句 */
    trial: string
    /** 译文里混着一整段没有翻译的原文 */
    leaks(translation: string): boolean
    /**
     * AI 说一个词的原形错了，能不能信。写法、读音要和书里的对得上；
     * loose 是它说明了这是口误、方言、故意写歪的，那时对不上也可以。不能信就是 null。
     */
    correct(word: { text: string; reading?: string | undefined }, right: { lemma: string; reading: string }, loose: boolean): { lemma: string; reading?: string } | null
    /** 词条里跟着每个意思写的：自动词他动词、可数不可数。note 是告诉 AI 什么时候写，英语写 */
    uses: { codes: readonly string[]; note: string }
    /** 把 AI 写的读音统一成书里的写法：音标两边加斜线 */
    spell(reading: string): string
  }
  /** 词表里查得到的：是哪一类词、重音。没有写的语言没有词表 */
  facts?: {
    /** 词表和应用放在一起，写在 public 下面的位置 */
    file: string
    /** 还没有读到词表时 table 是 null，看原形也能说出一些 */
    of(word: WordInBook, table: WordTable | null): WordFacts
  }
  /** 折算成多少个全角字，用来排版和画句子条 */
  width(text: string): number
  /** 句子太长时只取最后一小段 */
  tail(text: string): string
  /** 段落以它开头时不空格 */
  startsFlush(text: string): boolean
  /** 查的是一整句，还是单词、短语 */
  looksLikeSentence(text: string): boolean
}
/** 书里的一个词，用来查它本身的事 */
export interface WordInBook {
  /** 原形，和原形的读音 */
  lemma: string
  reading?: string | undefined
  pos: string
  type?: string | undefined
  form?: readonly string[] | undefined
}
/** 一个词本身的事，和它出现在哪一句没有关系。查不到的不写 */
export interface WordFacts {
  /** 肯定不是一个词，是分词切错的，不写标签 */
  broken?: true
  /** 更细的种类，例如五段动词。代码的叫法在 packages/locales/terms */
  type?: string
  /** 重音在第几拍后面降下来，0 是不降。有几种说法的，常用的在前 */
  accent?: number[]
  /** 书里没有写原形的读音时才有 */
  reading?: string
  /** 换掉说得不准的变形 */
  form?: string[]
}
