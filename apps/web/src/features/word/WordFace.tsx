import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import type { Word } from '@yuibook/shared'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cutting, type Spot } from '../../data/index.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { BookText, Excerpt } from '../../ui/index.ts'
import { SpeakWord } from './SpeakWord.tsx'
import { useWordFacts } from './useWordFacts.ts'
import { WordTags } from './WordTags.tsx'

const Root = styled('div')({ minWidth: 0, '--quiet-fg': `var(--cut-fg, ${role('on-surface-variant')})` })
const Top = styled('div')({ display: 'flex', alignItems: 'flex-start', '& > div': { flex: 1, minWidth: 0 }, '& > button': { flex: 'none' } })
/** 并排的卡片里，没有读音也留着位置（--reading-room），左右两边的大字才对得齐 */
const Reading = styled(BookText)({ display: 'block', fontSize: typeSize.captionSmall, lineHeight: '18px', color: 'var(--quiet-fg)', '&:empty': { minHeight: 'var(--reading-room,0)' } })
const Head = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  '& > .word': { minWidth: 0, fontSize: 'var(--word-size,1.4em)', lineHeight: 1.35, color: `var(--word, ${role('on-surface')})`, overflowWrap: 'anywhere', textAlign: 'left', '& > b': { fontWeight: 600 } },
  // 按钮 44 高，不把两行撑开
  '& > span > button': { flex: 'none', margin: '-6px 0' },
})
const Line = styled('div')({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px', marginTop: 4, '& > p': { minWidth: 0, lineHeight: 1.55 } })
const Notes = styled('small')({ display: 'block', marginTop: 4, fontSize: '.88em', lineHeight: 1.5, color: 'var(--quiet-fg)', '& > span': { display: 'block' } })

interface SpotProps {
  spot: Spot
  lang: Language
  native: string
}
/** 书里的写法是什么变形，和给读屏软件念的那句话 */
function useSpot({ spot: { text, word }, lang, native }: SpotProps) {
  const { t } = useTranslation('reader')
  const facts = useWordFacts(lang.code, { lemma: word.lemma, reading: word.lemmaReading, pos: word.pos, type: word.type, form: word.form })
  const terms = termsOf(lang.code, native)
  const form = terms.form({ pos: word.pos, form: facts.form ?? word.form })
  const cut = cutting(text, word.at, lang.space)
  // 音标是书里这个写法的，写在它旁边
  return { cut, lang: terms.lang, form, sound: lang.readingAbove ? '' : (word.reading ?? ''), spoken: form ? t('writtenForm', { text: cut.text, form }) : t('written', { text: cut.text }) }
}
/** 书里写成了别的样子：剪下那一小段，标出这个词，后面写变形 */
export function WordSpot(props: SpotProps) {
  const { cut, lang, form, sound, spoken } = useSpot(props)
  return <Excerpt testId={ids.word.excerpt} cutting={cut} lang={props.lang} label={{ text: [form, sound].filter(Boolean).join(' '), lang }} spoken={spoken} />
}
const Form = styled('span')({
  display: 'inline-flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  '& > b': { fontWeight: 500, color: `var(--word, ${role('on-surface')})`, overflowWrap: 'anywhere' },
  '& > b + i::before': { content: '"·"', margin: '0 5px' },
  // 音标整个换行，不在斜线后面断开
  '& > [data-sound]': { whiteSpace: 'nowrap' },
  '& > i + [data-sound]': { marginLeft: 4 },
})
const Hidden = styled('span')(visuallyHidden)
/** 原句就在旁边时，不用再剪一段：只写书里的写法和变形，如“敷いて·て形” */
export function WordForm(props: SpotProps) {
  const { cut, lang, form, sound, spoken } = useSpot(props)
  return (
    <Form data-testid={ids.word.form} data-id={cut.text} title={spoken}>
      <Hidden>{spoken}</Hidden>
      <BookText as="b" lang={props.lang} aria-hidden>
        {cut.text}
      </BookText>
      {form && (
        <i lang={lang} aria-hidden>
          {form}
        </i>
      )}
      {sound && (
        <i data-sound="" aria-hidden>
          {sound}
        </i>
      )}
    </Form>
  )
}

interface WordFaceProps {
  lang: Language
  /** 解释语言 */
  native: string
  word: Word
  /** 原形，能点的话由外面给 */
  name: ReactNode
  /** 意思，或者正在查 */
  meaning: ReactNode
  /** 书里和原形不一样的写法 */
  spots?: Spot[]
  speakId: string
  /** 右上角的按钮 */
  action?: ReactNode
  /** 接在最下面 */
  children?: ReactNode
}
/** 一个词：读音在上，大字写原形，旁边能念；书里写成别的样子就剪一小段；再是词性、重音和意思 */
export function WordFace({ lang, native, word, name, meaning, spots = [], speakId, action, children }: WordFaceProps) {
  const { t } = useTranslation('reader')
  const { lemma, lemmaReading, pos, type, dictionaryReading, note } = word
  const facts = useWordFacts(lang.code, { lemma, reading: lemmaReading, pos, type })
  // 音标只有书里那个写法的。写法和原形一样时，也就是原形的；不一样时查词表
  const reading = lemmaReading ?? (!lang.readingAbove && !spots.length ? word.reading : undefined) ?? facts.reading ?? ''
  return (
    <Root>
      <Top>
        <div>
          <Reading lang={lang} data-reading="">
            {reading !== lemma && reading}
          </Reading>
          <Head>
            {name}
            <SpeakWord testId={speakId} lang={lang.code} word={{ lemma, reading: lemmaReading, pos, type }} unusual={!!dictionaryReading} />
          </Head>
        </div>
        {action}
      </Top>
      {spots.map((spot) => (
        <WordSpot key={spot.word.at[0]} spot={spot} lang={lang} native={native} />
      ))}
      <Line>
        <WordTags lang={lang.code} native={native} word={{ lemma, reading: lemmaReading, pos, type }} />
        <p>{meaning}</p>
      </Line>
      {(dictionaryReading || note) && (
        <Notes>
          {dictionaryReading && <span>{t('dictionaryReading', { reading: dictionaryReading })}</span>}
          {note && <span>{note}</span>}
        </Notes>
      )}
      {children}
    </Root>
  )
}
