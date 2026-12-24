import type { WordInBook } from '@yuibook/languages'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { Term, TermRow } from '../../ui/index.ts'
import { useWordFacts } from './useWordFacts.ts'

/** 词性和重音。native 是解释语言，标签用它写。查不到的不写 */
export function WordTags({ lang, native, word }: { lang: string; native: string | undefined; word: WordInBook }) {
  const facts = useWordFacts(lang, word)
  const terms = termsOf(lang, native)
  const name = terms.word({ pos: word.pos, type: facts.type ?? word.type })
  if (facts.broken || (!name && !facts.accent)) return null
  return (
    <TermRow lang={terms.lang} data-testid={ids.word.tags}>
      {name && (
        <Term id="word" tinted>
          {name}
        </Term>
      )}
      {facts.accent && <Term id="accent">{terms.accent(facts.accent)}</Term>}
    </TermRow>
  )
}
