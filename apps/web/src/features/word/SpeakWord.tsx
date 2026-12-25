import { language, type WordInBook } from '@yuibook/languages'
import { SpeakButton } from '../player/index.ts'
import { useWordFacts } from './useWordFacts.ts'

interface SpeakWordProps {
  testId: string
  lang: string
  /** 原形，和原形的读音 */
  word: WordInBook
  /** 书上的读音和词典不同，直接送读音 */
  unusual?: boolean | undefined
  large?: boolean
  iconSize?: number
  className?: string
}
/**
 * 念一个词。哪里都念原形、送一样的读音，所以在阅读、收藏、详情里只要念过一次，别处就用存着的。
 */
export function SpeakWord({ testId, lang, word, unusual, ...look }: SpeakWordProps) {
  const facts = useWordFacts(lang, word)
  // 书里没有记读音的，用词表里的，几处才是同一份。音标不能送去念
  const reading = language(lang).speech.sayable ? word.reading || facts.reading : undefined
  return <SpeakButton testId={testId} clip={{ text: word.lemma, lang, ...(reading ? { reading, unusual: !!unusual } : {}) }} {...look} />
}
