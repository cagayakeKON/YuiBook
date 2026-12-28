import { styled } from '@mui/material/styles'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type AnswerRow, cardIn, cardOf, cardPrefix, exampleOf, explainTable, type FavoriteView, needsCard, type ResultView, resolveResult, useData, withCard } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { RULE } from './look.ts'

/** 以前查过、已经存在本机的词条。只看存着的，没有就没有，不去问 AI */
function useStored(v: FavoriteView): ResultView | null {
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const r = useMemo(() => resolveResult({ library, records }, { type: 'favorite', id: v.id }), [library, records, v.id])
  const name = r && needsCard(r) ? cardOf(r) : null
  const prefix = name && cardPrefix(name)
  const [found, setFound] = useState<{ prefix: string; rows: AnswerRow[] } | null>(null)
  useEffect(() => (prefix ? explainTable.watchAnswers(prefix, (rows) => setFound({ prefix, rows })) : undefined), [prefix])
  const card = name && found?.prefix === prefix ? cardIn(found?.rows ?? [], name)?.result : null
  return r && card ? withCard(r, card) : r
}

const Root = styled('section')({
  marginTop: 14,
  paddingTop: 10,
  borderTop: `1px solid ${RULE}`,
  overflowWrap: 'anywhere',
  '& > h2': { margin: '0 0 4px', fontSize: typeSize.bodySmall, lineHeight: '30px', fontWeight: 600 },
  '& > p': { margin: 0, fontSize: typeSize.caption, lineHeight: 1.8, whiteSpace: 'pre-line', color: role('on-surface-variant') },
  '& li': {
    position: 'relative',
    padding: '6px 0',
    '& > b': { display: 'block', fontSize: typeSize.caption, lineHeight: '24px', fontWeight: 500 },
    '& > q': { display: 'block', quotes: 'none', fontSize: typeSize.body, lineHeight: 1.75 },
    '& > p': { margin: 0, fontSize: typeSize.captionSmall, lineHeight: '22px', color: role('on-surface-variant') },
  },
  '[data-phone-study] &': { marginTop: 20, paddingTop: 16, '& > h2': { fontSize: typeSize.body, marginBottom: 6 }, '& > p, & li > p': { fontSize: typeSize.bodySmall, lineHeight: 1.7 }, '& li > q': { fontSize: typeSize.bodyLarge }, '& li + li': { borderTop: `1px solid ${RULE}` } },
  '& li:has(button)': { paddingRight: 44 },
  '& li > button, & li > span:has(> button)': { position: 'absolute', top: 6, right: -10 },
  '& li button': { width: 40, height: 40, '--icon-fg': role('on-surface-variant') },
})

/** 存着的别的意思和例句。没有就整段不出现 */
export function Extras({ v }: { v: FavoriteView }) {
  const { t } = useTranslation('favorites')
  const r = useStored(v)
  // 句子怎么拆的，是收藏时就写好的
  if (v.kind === 'sentence')
    return v.detail ? (
      <Root data-testid={ids.favorites.detailExtra}>
        <h2>{t('extra.structure')}</h2>
        <p>{v.detail}</p>
      </Root>
    ) : null
  // 上面已经有原句了，只有一句原句的不再写一遍
  const senses = r?.senses.filter((s) => s.text !== v.sentence || (s.meaning && s.meaning !== v.meaning)) ?? []
  if (!senses.length) return null
  return (
    <Root data-testid={ids.favorites.detailExtra}>
      <h2>{t(senses.some((s) => s.meaning) ? 'extra.senses' : 'extra.examples')}</h2>
      <ul>
        {senses.map((s) => {
          // 语法的例句后面常常直接接着译文，和阅读里一样分成两行
          const { source, translation } = s.translation ? { source: s.text, translation: s.translation } : exampleOf(s.text, v.lang, v.record.explainLang ?? '')
          return (
            <li key={s.meaning + s.text}>
              {s.meaning && <b>{s.meaning}</b>}
              {s.text && s.text !== v.sentence && (
                <>
                  <BookText as="q" lang={v.lang}>
                    {source}
                  </BookText>
                  {translation && <p>{translation}</p>}
                  {v.kind === 'word' && <SpeakButton testId={ids.favorites.detailExtraPlay} clip={{ text: s.text, lang: v.lang }} sentence iconSize={18} />}
                </>
              )}
            </li>
          )
        })}
      </ul>
    </Root>
  )
}
