import { language, type WordFacts, type WordInBook } from '@yuibook/languages'
import { useEffect, useMemo } from 'react'
import { loadWordTable, useWordTables } from '../../engine/text/facts.ts'

/** 一个词是哪一类、重音在哪里。显示时才查，不存进书和收藏，所以以前导入的、收藏的也有 */
export function useWordFacts(lang: string, { lemma, reading, pos, type, form }: WordInBook): WordFacts {
  const table = useWordTables((s) => s[lang]) ?? null
  useEffect(() => void loadWordTable(lang), [lang])
  return useMemo(() => language(lang).facts?.of({ lemma, reading, pos, type, form }, table) ?? {}, [lang, lemma, reading, pos, type, form, table])
}
