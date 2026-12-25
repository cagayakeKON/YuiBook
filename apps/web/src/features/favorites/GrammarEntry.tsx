import type { CSSObject } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { lineClamp, radius, typeSize, wellColor } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'
import { type EntryProps, Example, Found, quiet, Tail } from './entryParts.tsx'

/** 语法像一条规则：句型写在小底块里，后面是意思、用法和例子 */
export const grammarLook: CSSObject = {
  '& .word': { width: 'fit-content', maxWidth: '100%', padding: '2px 10px', borderRadius: radius.small, background: `var(--tag, ${wellColor})`, fontSize: typeSize.bodyLarge, lineHeight: '26px' },
  '& .meaning': { fontWeight: 500 },
  '& .usage': { display: 'block', marginTop: 2, fontSize: typeSize.bodySmall, lineHeight: '24px', color: quiet, ...lineClamp(2) },
}

export function GrammarEntry({ v, compact, query, match, picking, mixed }: EntryProps) {
  const { t } = useTranslation('favorites')
  return (
    <>
      <span className="head">
        <BookText as="b" className="word" lang={v.lang}>
          <Found text={v.text} query={query} />
        </BookText>
      </span>
      <span className="text">
        <span className="meaning">{v.meaning ? <Found text={v.meaning} query={query} /> : <span className="missing">{t('noMeaning')}</span>}</span>
        {v.detail && v.detail !== v.meaning && !compact && <span className="usage">{v.detail}</span>}
        {v.line.length > 0 && (!compact || match === 'sentence') && <Example v={v} query={query} match={match} picking={picking} />}
        <Tail v={v} query={query} match={match} mixed={mixed} compact={compact} />
      </span>
    </>
  )
}
