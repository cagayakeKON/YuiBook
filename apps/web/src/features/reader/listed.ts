import { isFunctionWord, type Word } from '@yuibook/shared'
import { hasLetters, phraseOf, type Sentence, type Spot, spotsOf, wordText } from '../../data/index.ts'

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
 * 词组和不同的词义不能合并。功能词保留各自的词位，点中有释义的功能词时也展开完整词卡。
 */
export function listed(s: Sentence, picked: number | null): { main: Listed[]; particles: Listed[] } {
  const on = picked === null ? undefined : s.words[picked]
  const groups: Word[][] = []
  for (const word of s.words) {
    if (!hasLetters(wordText(s, word)) || !(word.meaning || !isFunctionWord(word) || word === on)) continue
    const same =
      !isFunctionWord(word) &&
      groups.find((group) => {
        const w = group[0] as Word
        if (w.lemma !== word.lemma || (w.lemmaReading ?? '') !== (word.lemmaReading ?? '') || w.pos !== word.pos || w.note !== word.note || phraseOf(s, w) !== phraseOf(s, word)) return false
        // 首次出现时可能还没有释义，不能借这个空词义合并后面两种不同的意思。
        return !word.meaning || group.every((other) => !other.meaning || other.meaning === word.meaning)
      })
    if (same) same.push(word)
    else groups.push([word])
  }
  const all = groups.map((words) => {
    const first = words[0] as Word
    const selected = on && words.includes(on) ? on : null
    const explained = words.find((w) => w.meaning)
    // 词卡合并后仍以点中的那次出现定位、收藏并剪下原文。
    const word = selected ? (!selected.meaning && explained ? { ...selected, meaning: explained.meaning } : selected) : (explained ?? first)
    const spots = spotsOf(s, words).map((spot) => (selected && wordText(s, selected) === wordText(s, spot.word) ? { ...spot, word: selected } : spot))
    return { word, text: wordText(s, first), on: !!selected, spots }
  })
  const compact = (x: Listed) => isFunctionWord(x.word) && !(x.on && x.word.meaning)
  return { main: all.filter((x) => !compact(x)), particles: all.filter(compact) }
}
