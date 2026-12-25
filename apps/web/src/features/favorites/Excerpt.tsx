import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, faceOf } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, faceStyle, Marked } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { clipFor } from './actions.ts'
import { Landscape } from './Landscape.tsx'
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
const Alone = styled('p')({ margin: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant') })

export function Excerpt({ v }: { v: FavoriteView }) {
  const { t } = useTranslation('favorites')
  const go = useGo()
  const from = useFrom(v)
  const s = v.place?.book.sentences[v.place.index]
  const translation = v.kind === 'sentence' ? v.meaning : v.translation
  // 自己加的、没有写原句的，只说一声从哪里来
  if (!v.sentence) return <Alone data-testid={ids.favorites.detailSource}>{from}</Alone>
  return (
    <Root data-testid={ids.favorites.detailSource} data-plain={v.book ? undefined : ''} style={v.book ? faceStyle(faceOf(v.book)) : undefined}>
      <header>
        <p>{from}</p>
        <SpeakButton testId={ids.favorites.detailPlay} clip={clipFor(v)} sentence iconSize={18} />
      </header>
      <BookText as="q" lang={v.lang}>
        <Marked parts={markedLine(v)} />
      </BookText>
      <p>{translation || t('noTranslation')}</p>
      {v.place && s && (
        <>
          <Button testId={ids.favorites.detailToBook} iconEnd="goTo" onClick={() => go(paths.read(v.place?.book.id ?? ''), { state: { sentenceId: s.id } })}>
            {t('toBook')}
          </Button>
          <Landscape />
        </>
      )}
    </Root>
  )
}
