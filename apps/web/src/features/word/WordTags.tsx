import type { WordInBook } from '@yuibook/languages'
import { wordTableComing } from '../../engine/text/facts.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { ShortTerm } from '../../ui/index.ts'
import { useWordFacts } from './useWordFacts.ts'

/**
 * 词性和重音合在一个小标签里，写成“名 | 0·4”。native 是解释语言，标签用它写。
 * 重音照词表给的顺序，0 也是一种重音；查不到重音就只写词性，都查不到就不画。
 */
export function WordTags({ lang, native, word }: { lang: string; native: string | undefined; word: WordInBook }) {
  const facts = useWordFacts(lang, word)
  const terms = termsOf(lang, native)
  const tagged = { pos: word.pos, type: facts.type ?? word.type }
  const name = terms.short(tagged)
  const accent = facts.accent?.length ? facts.accent : null
  if (facts.broken || (!name && !accent)) return null
  const parts = [...(name ? [{ id: 'word', text: name }] : []), ...(accent ? [{ id: 'accent', text: accent.join('·') }] : [])]
  return <ShortTerm early={wordTableComing(lang)} testId={ids.word.tags} lang={terms.lang} parts={parts} spoken={terms.full(tagged, accent)} />
}
