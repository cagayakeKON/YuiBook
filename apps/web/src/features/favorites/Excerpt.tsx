import { styled } from '@mui/material/styles'
import { type MouseEvent, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, faceOf, favoriteTarget } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { BookText, Button, faceStyle, Icon, Pressable } from '../../ui/index.ts'
import { InlineText } from '../inline/index.ts'
import { SpeakButton } from '../player/index.ts'
import { clipFor } from './actions.ts'
import { Landscape } from './Landscape.tsx'
import { RULE } from './look.ts'
import { markedLine } from './markedLine.ts'

/** 出处：哪本书的哪一章、那一句、它的译文。底色是那本书的 */
const Root = styled('section')({
  '--sky': `color-mix(in srgb, ${role('primary-container')} 42%, ${role('paper')})`,
  position: 'relative',
  isolation: 'isolate',
  overflow: 'hidden',
  padding: '14px 16px 14px',
  borderRadius: corner.control,
  background: 'var(--sky)',
  '&[data-plain]': { '--sky': role('surface-container-low') },
  '&:has(> .MuiButton-root)': { paddingBottom: 0 },
  '& > header': {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    marginBottom: 10,
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    color: role('on-surface-variant'),
    '& > p': { flex: 1, minWidth: 0, margin: 0, overflowWrap: 'anywhere' },
    '& b': { marginRight: 6, fontSize: typeSize.bodySmall, lineHeight: '23px', fontWeight: 600, letterSpacing: '.015em', color: role('primary') },
  },
  // 看得见 32，点得到 44
  '& > header button': { width: 32, height: 32, margin: '0 -2px 0 0', background: role('paper'), '--icon-fg': role('primary'), '&::after': { inset: '-6px' } },
  '& > q': { display: 'block', quotes: 'none', fontSize: typeSize.subtitle, lineHeight: 1.86, lineBreak: 'strict', overflowWrap: 'anywhere' },
  '& > p': { margin: '8px 0 0', fontSize: typeSize.caption, lineHeight: 1.8, color: role('on-surface-variant'), textWrap: 'pretty', overflowWrap: 'anywhere' },
  '& > .MuiButton-root': { minHeight: 44, height: 44, margin: '5px 0 0 -5px', padding: '0 5px', fontSize: typeSize.captionSmall, gap: 5, '& > .MuiButton-endIcon': { margin: 0, '& > svg': { width: 15, height: 15 } } },
  '&[data-phone-study]': {
    background: 'transparent',
    padding: 0,
    borderRadius: 0,
    overflow: 'visible',
    '& > header': { minHeight: 44, margin: '0 -4px 9px 0', gap: 10 },
    '& > header > i': { height: 1, background: RULE, flex: '1 0 5px' },
    '& > header > .MuiButton-root': {
      height: 'auto',
      width: 'auto',
      background: 'none',
      minWidth: 0,
      textAlign: 'left',
      minHeight: 44,
      padding: 0,
      margin: 0,
      gap: 7,
      whiteSpace: 'normal',
      fontSize: typeSize.captionSmall,
      color: role('on-surface-variant'),
      '--icon-fg': role('primary'),
      '&::after': { inset: 0 },
      '& > span': { minWidth: 0, overflowWrap: 'anywhere' },
      '& .MuiButton-startIcon, & .MuiButton-endIcon': { flex: 'none', margin: 0, color: role('primary') },
      '& .MuiButton-endIcon svg': { width: 14, height: 14 },
    },
    '& > header button:not(.MuiButton-root)': { flex: 'none', margin: '0 5px', width: 34, height: 34, background: `color-mix(in srgb,${role('primary')} 10%,${role('paper')})`, '--icon-fg': role('primary'), '&::after': { inset: -5 } },
    '& > q': { fontSize: 'clamp(19px,5.6vw,22px)', lineHeight: 1.75, letterSpacing: '.015em', textWrap: 'balance', '&:lang(en)': { textWrap: 'pretty', lineHeight: 1.65 } },
    '&[data-kind=sentence]': { paddingTop: 8, '& > q': { fontSize: 'clamp(21px,6.2vw,25px)', lineHeight: 1.7, fontWeight: 550, textWrap: 'pretty' }, '& > .translation': { fontSize: typeSize.body } },
    '& mark': { color: role('primary'), boxShadow: 'none', background: `linear-gradient(to top,color-mix(in srgb,var(--word,${role('primary')}) 16%,transparent) 40%,transparent 40%)`, fontWeight: 600 },
    '& > q button': {
      display: 'inline',
      position: 'relative',
      borderRadius: 0,
      padding: 0,
      font: 'inherit',
      letterSpacing: 'inherit',
      verticalAlign: 'baseline',
      '&::after': { content: '""', position: 'absolute', height: 44, width: '100%', minWidth: 44, left: '50%', top: '50%', transform: 'translate(-50%, -50%)' },
    },
    '& > .translation': {
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      width: '100%',
      minHeight: 44,
      marginTop: 12,
      paddingLeft: 14,
      fontSize: typeSize.bodySmall,
      lineHeight: 1.75,
      color: role('on-surface-variant'),
      borderRadius: 0,
      '&::before': { content: '""', position: 'absolute', inset: '2px auto 2px 0', width: 2, borderRadius: corner.indicator, background: `color-mix(in srgb,${role('primary')} 27%,transparent)` },
    },
  },
  '& mark': { padding: '1px 0', borderRadius: 0, color: `var(--word, ${role('primary')})`, background: `color-mix(in srgb, var(--word, ${role('primary')}) 15%, transparent)`, boxShadow: `inset 0 -1.8px var(--word, ${role('primary')})` },
})

/** 从哪里来的。书移除了，书名还记得 */
function useFrom(v: FavoriteView): ReactNode {
  const { t } = useTranslation('favorites')
  const chapter = v.place?.book.chapterAt(v.place.index)?.title
  if (v.bookTitle)
    return (
      <>
        <BookText as="b" lang={v.book?.lang ?? v.lang}>
          {v.bookTitle}
        </BookText>
        {!v.book ? `· ${t('source.gone')}` : chapter && chapter !== v.bookTitle && <BookText lang={v.book.lang}>· {chapter}</BookText>}
      </>
    )
  return v.record.by ? t('fromApp', { by: v.record.by }) : t(v.record.source.from === 'lookup' ? 'fromLookup' : 'fromOwn')
}
const Hidden = styled('span')(visuallyHidden)
const Alone = styled('p')({ margin: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') })

export function Excerpt({ v, phoneStudy = false, onForm }: { v: FavoriteView; phoneStudy?: boolean; onForm?(e: MouseEvent<HTMLElement>): void }) {
  const { t } = useTranslation('favorites')
  const go = useGo()
  const from = useFrom(v)
  const [masked, setMasked] = useState(false)
  const s = v.place?.book.sentences[v.place.index]
  const translation = v.kind === 'sentence' ? v.meaning : v.translation
  // 自己加的、没有写原句的，只说一声从哪里来
  if (!v.sentence) return <Alone data-testid={ids.favorites.detailSource}>{from}</Alone>
  const returnToBook = () => {
    if (s && v.place) go(paths.read(v.place.book.id), { state: favoriteTarget(s, v.record) })
  }
  return (
    <Root data-kind={v.kind} data-phone-study={phoneStudy ? '' : undefined} data-testid={ids.favorites.detailSource} data-plain={v.book ? undefined : ''} style={v.book && !phoneStudy ? faceStyle(faceOf(v.book)) : undefined}>
      <header>
        {phoneStudy && v.place && s ? (
          <Button testId={ids.favorites.detailToBook} icon="book" iconEnd="goTo" onClick={returnToBook}>
            <Hidden>{t('toBook')} </Hidden>
            <span>{from}</span>
          </Button>
        ) : (
          <p>{from}</p>
        )}
        {phoneStudy && <i aria-hidden />}
        <SpeakButton testId={ids.favorites.detailPlay} clip={clipFor(v)} sentence iconSize={18} />
      </header>
      <BookText as="q" lang={v.lang}>
        {phoneStudy && v.kind === 'word' && onForm ? (
          markedLine(v).map((part, i) =>
            part.mark ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: 原句里同一词可能出现多次
              <Pressable data-testid={ids.favorites.detailForm} key={i} aria-haspopup="dialog" aria-label={t('study.form', { text: part.text })} onClick={onForm}>
                <mark>
                  <InlineText place={v.place} text={part.text} />
                </mark>
              </Pressable>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同一原句内的固定片段
              <InlineText key={i} place={v.place} text={part.text} />
            ),
          )
        ) : (
          <InlineText place={v.place} parts={markedLine(v)} />
        )}
      </BookText>
      {phoneStudy && translation ? (
        <Pressable className="translation" data-testid={ids.favorites.detailTranslation} aria-expanded={!masked} onClick={() => setMasked(!masked)}>
          {masked ? (
            <>
              <Icon name="eye" size={17} />
              {t('study.reveal')}
            </>
          ) : (
            <InlineText place={v.place} translated text={translation} />
          )}
        </Pressable>
      ) : (
        <p>{translation ? <InlineText place={v.place} translated text={translation} /> : t('noTranslation')}</p>
      )}
      {!phoneStudy && v.place && s && (
        <>
          <Button testId={ids.favorites.detailToBook} iconEnd="goTo" onClick={returnToBook}>
            {t('toBook')}
          </Button>
          <Landscape />
        </>
      )}
    </Root>
  )
}
