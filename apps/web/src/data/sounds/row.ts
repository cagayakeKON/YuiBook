/** 念好的一个声音 */
export interface SoundRow {
  /** 句子：书、声音、句子编号；单词：语言、声音、写法、读音 */
  key: string
  lang: string
  /** 哪种声音，哪个模型念的。模型只记着，换了模型也不重念 */
  voice: string
  model: string
  /** 送去念的文字 */
  text: string
  /** 在哪个文件的第几秒到第几秒。一章都有了以后，好多句在同一个文件里 */
  file: string
  from: number
  to: number
  /** 用了多少 token，花了多少美元 */
  input: number
  output: number
  cost: number
  /** 放过几次。从第二次起才算省下 */
  uses: number
  madeAt: number
}
/** 压好的 MP3 一秒固定这么多字节，所以多长、在文件的哪里都能直接算 */
export const BYTES_PER_SECOND = 8000
