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
    /** 选模型时拿来试的一句 */
    trial: string
    /** 译文里混着一整段没有翻译的原文 */
    leaks(translation: string): boolean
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
