import type { CSSObject } from '@mui/material/styles'
import { language } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { BookText } from '../../ui/index.ts'
import { SpeakWord, useWordFacts, WordTags } from '../word/index.ts'
import { type EntryProps, Example, Found, SMALL, Tail, WIDE } from './entryParts.tsx'

/** 单词像词典里的一条：读音在上，词用词性的颜色，后面是意思和它的原句 */
export const wordLook: CSSObject = {
  '& .word': { fontSize: typeSize.titleSmall, lineHeight: '28px', color: `var(--word, ${role('on-surface')})`, hyphens: 'auto' },
  [WIDE]: {
    // 词、喇叭、意思、「详情」在同一行，读音浮在词的上面
    '&:not([data-compact]):has(.reading)': { '& > .text': { paddingTop: 18 }, '& > .head > .sound': { top: 8 } },
  },
  '&[data-compact]': {
    // 读音写在词的后面，一条只占两行
    '& > .head': { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 },
    '& .word': { fontSize: typeSize.subtitle, lineHeight: '26px' },
    '& .reading': { order: 1 },
  },
  [SMALL]: {
    '&[data-compact] > .head': { display: 'block' },
  },
}

export function WordEntry({ v, compact, query, match, picking, mixed }: EntryProps) {
  const { t } = useTranslation('favorites')
  const lang = language(v.lang)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  // 收藏时不知道读音的，用词表里的，和阅读时的卡片一样
  const facts = useWordFacts(v.lang, word)
  const said = v.reading || facts.reading || ''
  return (
    <>
      <span className="head">
        {said && said !== v.text && (
          <BookText className="reading" lang={lang}>
            <Found text={said} query={query} />
          </BookText>
        )}
        <BookText as="b" className="word" lang={lang}>
          <Found text={v.text} query={query} />
        </BookText>
        {!picking && (
          <span className="sound">
            <SpeakWord testId={ids.favorites.itemSpeak} lang={v.lang} word={word} unusual={v.unusual} iconSize={20} />
          </span>
        )}
      </span>
      <span className="text">
        <span className="meaning">
          <WordTags lang={v.lang} native={v.record.explainLang} word={word} />
          {v.meaning ? <Found text={v.meaning} query={query} /> : <span className="missing">{t('noMeaning')}</span>}
        </span>
        {v.line.length > 0 && (!compact || match === 'sentence') && <Example v={v} query={query} match={match} picking={picking} />}
        <Tail v={v} query={query} match={match} mixed={mixed} compact={compact} />
      </span>
    </>
  )
}
