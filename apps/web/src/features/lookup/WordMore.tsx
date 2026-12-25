import { styled } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import type { ResultRef } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { nativeOf, type ResultView, resolveResult, useData } from '../../data/index.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { BookText, IconButton, SkeletonLines, Term } from '../../ui/index.ts'
import { Asking, TroubleButtons } from '../explain/index.ts'
import { playClip } from '../player/index.ts'
import { useCard } from './useWhole.ts'

const List = styled('ul')({ display: 'grid', '& > li': { position: 'relative', padding: '9px 44px 10px 0', '& + li': { borderTop: '1px solid var(--rule)' } } })
const Item = styled('li')({
  '& > b': { display: 'block', fontWeight: 600, lineHeight: 1.5, '& > span': { marginLeft: 8, verticalAlign: 1 } },
  '& > q': { display: 'block', fontSize: '1.06em', lineHeight: 1.7, fontWeight: 500 },
  '& > p': { fontSize: '.94em', lineHeight: 1.6, color: role('on-surface-variant') },
  '& > button': { position: 'absolute', top: 4, right: -10 },
})
const Quiet = styled('div')({ fontSize: '.94em', lineHeight: 1.6, color: role('on-surface-variant'), '--help-margin': '6px 0 0' })

/** 点开一个词以后，下面接着列出别的意思和例句。查过的直接用存着的，没有才去查一次 */
export function WordMore({ word }: { word: Extract<ResultRef, { type: 'word' }> }) {
  const state = useData((s) => s)
  const r = resolveResult(state, word)
  return r ? <Card r={r} /> : null
}
function Card({ r: stored }: { r: ResultView }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { r, asking, slow, trouble, ask } = useCard(stored)
  const terms = termsOf(r.lang, nativeOf(r))
  return (
    <>
      {r.senses.length > 0 && (
        <List>
          {r.senses.map((s) => (
            <Item key={s.text} data-testid={ids.lookup.sense}>
              {s.meaning && (
                <b>
                  {s.meaning}
                  {!!s.uses?.length && <Term id="use">{terms.use(s.uses)}</Term>}
                </b>
              )}
              <BookText as="q" lang={language(r.lang)}>
                {s.text}
              </BookText>
              {s.translation && <p>{s.translation}</p>}
              <IconButton testId={ids.lookup.sensePlay} size="medium" icon="speak" iconSize={20} label={t('action.listen')} onClick={() => playClip({ text: s.text, lang: r.lang })} />
            </Item>
          ))}
        </List>
      )}
      {asking && !r.senses.some((s) => s.meaning) && (
        <Quiet>
          <Asking slow={slow} what="askingWord" />
          <SkeletonLines widths={[34, 82]} />
        </Quiet>
      )}
      {trouble && !asking && (
        <Quiet data-testid={ids.explain.trouble} data-id={trouble}>
          {trouble === 'key' ? t('explain:more') : t(`explain:trouble.${trouble}`)}
          <TroubleButtons trouble={trouble} onRetry={ask} />
        </Quiet>
      )}
    </>
  )
}
