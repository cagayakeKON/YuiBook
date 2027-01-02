import { englishFacts } from './facts/en.ts'
import { splitSentences, splitWords } from './segment.ts'
import type { Language } from './types.ts'

/** 称呼、军衔这类缩写，还有人名的首字母（I 除外，那是“我”） */
const UNFINISHED = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Messrs|Dr|Prof|St|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Mme|Mlle|vs|Vol|Fig|[A-HJ-Z])\.$/u
/** he said，或者 Alice cried */
const SAID = 'said|asked|cried|replied|answered|shouted|whispered|exclaimed|called|added|thought|repeated|continued|muttered|murmured|began|returned|remarked|screamed|sighed|inquired|demanded'
/** 变形以后第一个字母也不一样的：went、was、better、ate */
const IRREGULAR = new Set(['be', 'go', 'eat', 'good', 'well', 'bad', 'ill', 'little', 'some', 'i', 'we', 'he', 'she', 'they'])
const AFTER_QUOTE = new RegExp(`^(?:\\p{Ll}|(?:The \\p{L}+|\\p{Lu}\\p{L}*(?: \\p{Lu}\\p{L}*)?) (?:${SAID})\\b)`, 'u')

export const en: Language = {
  code: 'en',
  space: ' ',
  font: 'literata',
  verticalTitle: false,
  readingAbove: false,
  justify: false,
  lineWidth: { wide: 30, narrow: 26 },
  sample: 'Ag',
  detect: (text) => (/[a-z]{2}/i.test(text) ? 0.8 : /[a-z]/i.test(text) ? 0.5 : 0),
  // 只看字母分不出法语、德语，所以数最常见的那些小词
  share: (text) => Math.min(1, (text.match(/\b(?:the|and|of|to|that|was|he|she|it|his|her|with|had|for|you|is)\b/gi)?.length ?? 0) / Math.max(1, text.match(/[\p{L}’']+/gu)?.length ?? 0) / 0.12),
  sentences: (text) => splitSentences(text, 'en', { unfinished: UNFINISHED, afterQuote: AFTER_QUOTE }),
  words: (text) => splitWords(text, 'en'),
  ruby: (text) => [{ text }],
  // 写整齐以后，“twenty one”会变成“21”，和原文反而差得远
  hearing: { code: 'en', tidy: false },
  seconds: (text) => text.length * 0.065 + 0.6,
  speech: {
    trial: 'She read slowly, listening to the rain outside.',
    style: 'Read this English text aloud in a natural, calm voice.',
    plain: (text) => text.normalize('NFKC').trim().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLowerCase(),
    sayable: false,
  },
  explain: {
    name: 'English',
    notes: 'Take phrasal verbs and fixed expressions (give up, by and large) as phrases. Titles of grammar points use the usual form learners know, such as used to do, no sooner … than.',
    reading: 'in General American IPA, without slashes',
    cutting: 'a word is what stands between spaces or punctuation; a contraction such as don’t is one word',
    trial: 'She had half a mind to walk out, but her manners got the better of her.',
    // 人名留着原文不要紧，连着六个词才算
    leaks: (translation) => /(?:[A-Za-z]+['’]?[A-Za-z]*[\s,;]+){5,}[A-Za-z]+/.test(translation.replace(/[「『“"][^」』”"]*[」』”"]/g, '')),
    // 音标用词表里的，不用 AI 写的
    correct({ text }, { lemma }, loose) {
      if (!/^\p{L}[\p{L}'’ -]*$/u.test(lemma) || /[^\p{Script=Latin}'’ -]/u.test(lemma) || lemma.length > text.length + 6) return null
      return loose || lemma[0]?.toLowerCase() === text[0]?.toLowerCase() || IRREGULAR.has(lemma.toLowerCase()) ? { lemma } : null
    },
    uses: { codes: ['transitive', 'intransitive', 'countable', 'uncountable'], note: 'for a verb "transitive" or "intransitive", for a noun "countable" or "uncountable", as it is in this meaning, both only when both are normal' },
    spell: (reading) => (reading ? `/${reading.replace(/^[/[]|[/\]]$/g, '')}/` : ''),
  },
  facts: { file: 'words/en.bin', of: englishFacts },
  width: (text) => text.length * 0.54,
  tail: (text) => text.split(' ').slice(-9).join(' '),
  startsFlush: () => false,
  looksLikeSentence: (text) => text.length >= 28 || text.trim().split(/\s+/).length > 5,
}
