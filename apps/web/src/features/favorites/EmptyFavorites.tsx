import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { type Book, brief, faceOf, getData, pieces, positionOf, useData, wordDraft } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, EmptyLayout, EmptyWords, emptyCard, Pressable, Seal } from '../../ui/index.ts'
import { useToggleSaved } from '../saving/index.ts'

const Try = styled('div')(({ theme }) => ({
  ...emptyCard(theme),
  flexDirection: 'column',
  gap: 20,
  '& > p:first-of-type': { display: 'flex', alignItems: 'center', gap: 10, fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, '& > [lang]': { marginRight: 14 } },
  '& > p:last-of-type': { opacity: 0.86 },
  '& > div': { flex: 1, alignContent: 'center', fontSize: 'clamp(24px,4.2cqi,64px)', lineHeight: 2, fontWeight: 500, lineBreak: 'strict', textWrap: 'pretty', '&[data-loose]': { lineHeight: 1.7 } },
}))
const Pick = styled(Pressable)({
  display: 'inline',
  verticalAlign: 'baseline',
  font: 'inherit',
  color: 'inherit',
  padding: '0 .06em',
  borderRadius: radius.small,
  textDecoration: `underline dotted 2px color-mix(in srgb, ${role('accent')} 90%, transparent)`,
  textUnderlineOffset: '.28em',
  '@media (hover: hover)': { '&:hover': { color: role('accent') } },
})
const canSave = (w: Word) => w.meaning !== '' && !isFunctionWord(w)
/** 不太长，又有几个词可以点的一句 */
const LONGEST = 54
function findSentence(books: Book[]) {
  const state = getData()
  for (const book of books) {
    for (const from of [Math.max(0, positionOf(state, book)), 0]) {
      const index = book.sentences.findIndex((s, i) => !!s && i >= from && book.lang.width(s.text) < LONGEST && s.words.filter(canSave).length > 3)
      if (index >= 0) return { book, index }
    }
  }
  return null
}

/** 还没有收藏时，拿正在读的书里的一句话来试：点一个词，它就是第一条收藏 */
export function EmptyFavorites({ book }: { book: Book | undefined }) {
  const { t } = useTranslation(['favorites', 'common'])
  const go = useGo()
  const library = useData((s) => s.library)
  const toggle = useToggleSaved()
  const place = findSentence([...(book ? [book] : []), ...library.books])
  const sentence = place?.book.sentences[place.index]
  return (
    <EmptyLayout data-testid={ids.favorites.empty}>
      <EmptyWords>
        <h1>{t('empty.title')}</h1>
        <p>{t('empty.text')}</p>
        <div>
          <Button testId={ids.favorites.emptyShelf} variant="tonal" size="large" icon="library" onClick={() => go(paths.shelf)}>
            {t('empty.shelf')}
          </Button>
          <Button testId={ids.favorites.emptyAdd} variant="tonal" size="large" icon="plus" onClick={() => editFavoriteDialog.open({})}>
            {t('empty.add')}
          </Button>
        </div>
      </EmptyWords>
      {place && sentence && (
        <Try>
          <p>
            <Seal face={faceOf(place.book)} size={32} />
            <BookText lang={place.book.lang}>{place.book.title}</BookText>
            {t('common:sentenceNumber', { n: place.index + 1 })}
          </p>
          <BookText as="div" lang={place.book.lang} data-loose={place.book.lang.justify ? undefined : ''}>
            {pieces(sentence).map((p) =>
              p.word && canSave(p.word) ? (
                <Pick key={p.n} data-testid={ids.favorites.emptyWord} data-id={p.word.lemma} aria-label={t('empty.save', { word: p.text })} title={brief(p.word.meaning)} onClick={() => toggle(wordDraft(library, place, p.word as Word))}>
                  {p.text}
                </Pick>
              ) : (
                p.text
              ),
            )}
          </BookText>
          <p>{t('empty.try')}</p>
        </Try>
      )}
    </EmptyLayout>
  )
}
