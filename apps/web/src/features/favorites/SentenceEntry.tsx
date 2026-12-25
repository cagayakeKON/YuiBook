import type { CSSObject } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { corner, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { clipFor } from './actions.ts'
import { type EntryProps, Found, quiet, Tail, WIDE } from './entryParts.tsx'

/** 句子像摘抄：左边一道线，原文在前，译文小一号跟在下面；够宽时左右对着看 */
export const sentenceLook: CSSObject = {
  '--indent': '14px',
  '& > .head': {
    paddingLeft: 'var(--indent)',
    '&::before': { content: '""', position: 'absolute', left: 0, top: 5, bottom: 5, width: 3, borderRadius: corner.tick, background: `color-mix(in srgb, ${role('primary')} 45%, transparent)` },
  },
  '& > .text': { paddingLeft: 'var(--indent)' },
  '& .word': { fontSize: typeSize.bodyLarge, lineHeight: '30px', fontWeight: 500, ...lineClamp(5) },
  '& .meaning': { fontSize: typeSize.bodySmall, lineHeight: '24px', color: quiet },
  [WIDE]: { '&:not([data-compact])': { gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,1fr)', '& > .text': { paddingLeft: 0, paddingTop: 3 } } },
  '&[data-compact]': { gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,1fr)' },
  '&[data-compact] .word': { ...lineClamp(2), lineHeight: '26px' },
  '&[data-compact] .meaning': lineClamp(1),
}

export function SentenceEntry({ v, compact, query, match, picking, mixed }: EntryProps) {
  const { t } = useTranslation('favorites')
  return (
    <>
      <span className="head">
        <BookText as="b" className="word" lang={v.lang}>
          <Found text={v.text} query={query} />
        </BookText>
        {!picking && (
          <span className="sound">
            <SpeakButton testId={ids.favorites.itemPlay} clip={clipFor(v)} sentence iconSize={20} />
          </span>
        )}
      </span>
      <span className="text">
        <span className="meaning">{v.meaning ? <Found text={v.meaning} query={query} /> : <span className="missing">{t('noTranslation')}</span>}</span>
        <Tail v={v} query={query} match={match} mixed={mixed} compact={compact} position />
      </span>
    </>
  )
}
