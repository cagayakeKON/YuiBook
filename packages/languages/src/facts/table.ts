/**
 * 词表：一行一个词，“写法 \t 读音 \t 种类和重音”，整行按字的编码从小到大排，头尾各有一个换行。
 * 读音是平假名，和写法一样时空着。由 scripts/words.mjs 做好，压缩后随应用一起。
 *
 * 种类和重音写在一起，几种之间空一格，常用的在前：g0 是重音 0 的五段动词。
 * g 五段、i 一段、s サ变、k カ变、a 形容词、j 形容动词、r 连体词、n 名词、z 能接 する 的名词、
 * p 代词、d 副词、c 接续词、t 感叹词、x 不知道是哪种。
 *
 * 英语的读音是音标，不带斜线，由 scripts/words-en.mjs 做好。种类只在名词、动词念法不同时才写，见 facts/en.ts。
 */
export interface WordTable {
  /** 这个写法的每一种读法。没有就是空的 */
  find(written: string): { reading: string; kinds: string }[]
}

export function openTable(text: string): WordTable {
  /** 第一行不小于 key 的从哪里开始 */
  const seek = (key: string): number => {
    let low = 1
    let high = text.length
    while (low < high) {
      const from = text.lastIndexOf('\n', ((low + high) >> 1) - 1) + 1
      const start = Math.max(from, low)
      const end = text.indexOf('\n', start)
      if (text.slice(start, end) < key) low = end + 1
      else high = start
    }
    return low
  }
  return {
    find(written) {
      const key = `${written}\t`
      const out: { reading: string; kinds: string }[] = []
      for (let at = seek(key); written && text.startsWith(key, at); ) {
        const end = text.indexOf('\n', at)
        const [reading = '', kinds = ''] = text.slice(at + key.length, end).split('\t')
        out.push({ reading, kinds })
        at = end + 1
      }
      return out
    },
  }
}
