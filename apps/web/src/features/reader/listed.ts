import { isFunctionWord, type Word } from '@yuibook/shared'
import { hasLetters, type Sentence, type Spot, spotsOf, wordText } from '../../data/index.ts'

export interface Listed {
  word: Word
  text: string
  /** 就是点的那个词 */
  on: boolean
  /** 写得和原形不一样的那几处 */
  spots: Spot[]
}
/**
 * 一句里要列出来的词：同一个词、意思也一样的只列一次，写法不同就把每一种都写上（見た、見て）。
 * 没有意思的助词不列，除非点的就是它。词组单独列，放在它的第一个词前面。
 */
export function listed(s: Sentence, picked: number | null): { main: Listed[]; particles: Listed[] } {
  const on = picked === null ? undefined : s.words[picked]
  const groups: Word[][] = []
  for (const word of s.words) {
    if (!hasLetters(wordText(s, word)) || !(word.meaning || !isFunctionWord(word) || word === on)) continue
    const same = groups.find(([w]) => w && w.lemma === word.lemma && (w.lemmaReading ?? '') === (word.lemmaReading ?? '') && isFunctionWord(w) === isFunctionWord(word) && (w.meaning === word.meaning || !w.meaning || !word.meaning) && (!isFunctionWord(w) || wordText(s, w) === wordText(s, word)))
    if (same) same.push(word)
    else groups.push([word])
  }
  const all = groups.map((words) => {
    const word = words.find((w) => w.meaning) ?? (words[0] as Word)
    return { word, text: wordText(s, words[0] as Word), on: !!on && words.includes(on), spots: spotsOf(s, words) }
  })
  return { main: all.filter((x) => !isFunctionWord(x.word)), particles: all.filter((x) => isFunctionWord(x.word)) }
}
