import { styled } from '@mui/material/styles'
import { isFunctionWord, type Word } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { type Book, brief, faceOf, getData, pieces, positionOf, useData, wordDraft } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { ellipsis, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, EmptyLayout, EmptyWords, Pressable, Seal } from '../../ui/index.ts'
import { useToggleSaved } from '../saving/index.ts'
import { favorites } from './store.ts'

/** 本子的第一页：横线上写着书里的一句话 */
const Sheet = styled('div')(({ theme }) => ({
  padding: '20px 20px 24px',
  borderRadius: radius.outer,
  background: role('paper'),
  '& > .from': { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', color: role('on-surface-variant'), '& > [lang]': ellipsis, '& > small': { flex: 'none', font: 'inherit' } },
  '& > .lines': {
    '--line': '2.1em',
    margin: '16px 0 20px',
    fontSize: 'clamp(22px,3.4cqi,40px)',
    lineHeight: 'var(--line)',
    fontWeight: 500,
    lineBreak: 'strict',
    backgroundImage: `repeating-linear-gradient(transparent 0 calc(var(--line) - 1px),${role('outline-variant')} calc(var(--line) - 1px) var(--line))`,
  },
  '& > p': { margin: 0, fontSize: typeSize.body, lineHeight: '26px', color: role('on-surface-variant') },
  [theme.containerQueries('page').up(940)]: { padding: '36px 44px 40px', '& > .lines': { margin: '24px 0 28px' } },
  // 手机上整页是一张纸，字和上面的标题对齐
  [theme.breakpoints.down('sm')]: { padding: 0, background: 'none' },
}))
const Choice = styled(Pressable)({
  display: 'inline',
  verticalAlign: 'baseline',
  font: 'inherit',
  color: 'inherit',
  padding: '0 .06em',
  borderRadius: radius.small,
  textDecoration: `underline dotted 2px ${role('primary')}`,
  textUnderlineOffset: '.24em',
  '@media (hover: hover)': { '&:hover': { color: role('primary') } },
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
          <Button testId={ids.favorites.emptyAdd} size="large" icon="plus" onClick={() => editFavoriteDialog.open({ onSaved: favorites.added })}>
            {t('empty.add')}
          </Button>
        </div>
      </EmptyWords>
      {place && sentence && (
        <Sheet>
          <div className="from">
            <Seal face={faceOf(place.book)} size={28} />
            <BookText lang={place.book.lang}>{place.book.title}</BookText>
            <small>{t('common:sentenceNumber', { n: place.index + 1 })}</small>
          </div>
          <BookText as="div" className="lines" lang={place.book.lang}>
            {pieces(sentence).map((p) =>
              p.word && canSave(p.word) ? (
                <Choice key={p.n} data-testid={ids.favorites.emptyWord} data-id={p.word.lemma} aria-label={t('empty.save', { word: p.text })} title={brief(p.word.meaning)} onClick={() => toggle(wordDraft(library, place, p.word as Word))}>
                  {p.text}
                </Choice>
              ) : (
                p.text
              ),
            )}
          </BookText>
          <p>{t('empty.try')}</p>
        </Sheet>
      )}
    </EmptyLayout>
  )
}
