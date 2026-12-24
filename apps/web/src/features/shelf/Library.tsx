import { styled } from '@mui/material/styles'
import { defaultLanguage, languages } from '@yuibook/languages'
import { type CSSProperties, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { around, type Book, faceOf, findBooks, markText, positionOf, recentBooks, removedSamples, restoreSamples, run, stripLengths, useData, useDataShallow } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { elevation, lineClamp, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Cover, FootNote, faceStyle, holdable, Icon, IconButton, IndexList, IndexRow, Marked, Nothing, Pick, Pressable, Seal, SearchField, Section, SectionHead, Segmented, Strip, toast, useLongPress, useWidth } from '../../ui/index.ts'
import { CloudBadge, CloudText } from '../cloud/index.ts'
import { Incomplete, useFound } from '../finding/index.ts'
import { useAsk } from '../lookup/index.ts'
import { bookActions } from './actions.ts'
import { shelfColumns } from './columns.ts'
import { ImportState } from './ImportState.tsx'
import { type ShelfFilter, setShelf, useShelf } from './store.ts'

const matches = (filter: ShelfFilter) => (book: Book) => filter === 'all' || (filter === 'audio' ? book.recording !== null : book.lang.code === filter)
const SHOWN = 8

const Head = styled(SectionHead)(({ theme }) => ({
  '& > h2': { marginRight: 0 },
  '& > .search': { width: 264, marginLeft: 'auto', '& > *': { width: '100%' } },
  '& > .toggle': { display: 'none' },
  '& > .sort': { marginRight: -8 },
  // 一行放不下时收成一个按钮，点开后占满下一行
  [theme.containerQueries('page').down(900)]: {
    '& > h2': { flex: 1 },
    '& > .toggle': { display: 'inline-flex', order: 1, marginRight: -4 },
    '& > .sort': { order: 1 },
    '& > .search': { display: 'none', order: 2, width: '100%' },
    '& > .search[data-open=true]': { display: 'flex' },
  },
  [theme.breakpoints.down('sm')]: { '& > .MuiToggleButtonGroup-root': { order: 2, width: '100%' } },
}))
const Grid = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: '32px var(--gap)' })
const Item = styled('article')(({ theme }) => ({
  ...holdable,
  width: 'calc((100% - var(--gap)*(var(--columns) - 1))/var(--columns) - .1px)',
  position: 'relative',
  '& > [data-strip]': { marginTop: 12 },
  '& strong': { fontWeight: 600, fontSize: typeSize.bodyLarge, lineHeight: '24px', ...lineClamp(3) },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), '& svg': { display: 'inline', verticalAlign: -3, marginLeft: 8, color: role('primary') } },
  [theme.containerQueries('page').up(1500)]: { '& strong': { fontSize: typeSize.subtitleLarge, lineHeight: '28px' } },
}))
const CoverButton = styled(Pressable)({
  width: '100%',
  borderRadius: radius.book,
  backgroundImage: 'none',
  transition: 'translate .3s cubic-bezier(.2,0,0,1)',
  '@media (hover: hover)': { '&:hover': { translate: '0 -6px', '& > span': { boxShadow: elevation.bookLifted } } },
})
/** 封面，和角上的一个小按钮 */
const Front = styled('div')({ position: 'relative', '& > button + button': { position: 'absolute', right: 8, bottom: 8, transition: 'translate .3s cubic-bezier(.2,0,0,1)' }, '@media (hover: hover)': { '& > button:first-of-type:hover + button': { translate: '0 -6px' } } })
const Caption = styled('div')({ display: 'flex', alignItems: 'flex-start', gap: 4, marginTop: 8, '& > span': { flex: 1 }, '& > button': { margin: '-8px -10px 0 0' } })
const Found = styled('div')({
  marginTop: 8,
  '&[data-below]': { marginTop: 44 },
  '& > h3': { fontWeight: 500, fontSize: typeSize.bodyLarge, lineHeight: '24px', marginBottom: 8, '& > small': { fontSize: typeSize.caption, fontWeight: 400, color: role('on-surface-variant'), marginLeft: 12 } },
  '& > button': { margin: '12px 0 0 -12px' },
})

function BookItem({ book }: { book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const face = faceOf(book)
  const at = useData((s) => positionOf(s, book))
  const hold = useLongPress()
  return (
    <Item data-testid={ids.shelf.book} data-id={book.id} style={faceStyle(face)} {...hold(bookActions.at(book.id))}>
      <Front>
        <CoverButton data-testid={ids.shelf.bookCover} data-id={book.id} aria-label={t('open', { title: book.title })} onClick={(e) => go(paths.read(book.id), { morph: true, from: e.currentTarget.querySelector('span') })}>
          <Cover face={face} />
        </CoverButton>
        <CloudBadge book={book} />
      </Front>
      <div data-strip="">
        <Strip look="thin" lengths={stripLengths(book)} at={at} />
      </div>
      <Caption>
        <span>
          <BookText as="strong" lang={book.lang}>
            {book.title}
          </BookText>
          <small>
            <BookText lang={book.lang}>{book.author}</BookText>
            <ImportState bookId={book.id} />
            {book.recording && (
              <span role="img" aria-label={t('audiobook')}>
                <Icon name="audio" size={16} />
              </span>
            )}
          </small>
        </span>
        <IconButton testId={ids.shelf.bookMenu} data-id={book.id} icon="more" label={t('common:action.moreOf', { title: book.title })} aria-haspopup="menu" onClick={bookActions.onButton(book.id)} />
      </Caption>
      <CloudText book={book} under />
    </Item>
  )
}

/** 全部小说：封面自己说话。搜索时下面接着列出正文里找到的句子 */
export function Library() {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const ask = useAsk()
  const { filter, sort, query, searching, allFound } = useShelf()
  const books = useData((s) => s.library.books)
  const recent = useDataShallow(recentBooks)
  const removed = useData(removedSamples)
  const [grid, width] = useWidth()
  const listed = useMemo(() => {
    const rank = (b: Book) => (recent.includes(b) ? recent.indexOf(b) : recent.length)
    return books.filter(matches(filter)).sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title, defaultLanguage.code) : rank(a) - rank(b)))
  }, [books, filter, sort, recent])
  const shown = findBooks(listed, query)
  const { list: sentences, incomplete, retry } = useFound(listed, query)
  const { columns, gap } = shelfColumns(width, query ? listed.length : shown.length, width < 580)
  const filters: { value: ShelfFilter; label: string }[] = [{ value: 'all', label: t('filterAll') }, ...languages.map(({ code }) => ({ value: code, label: t(`common:language.${code as keyof typeof import('@yuibook/locales').resources['zh-Hans']['common']['language']}`) })), { value: 'audio', label: t('audiobooks') }]
  // 一开始找，就把搜索框移到最上面，下面全留给结果。窄的屏幕上键盘会占掉一半，点开搜索框就移
  const section = useRef<HTMLElement>(null)
  const seeking = width > 0 && ((width < 900 && searching) || query !== '')
  useEffect(() => {
    if (seeking) section.current?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [seeking])
  const setQuery = (q: string) => setShelf({ query: q, allFound: false })
  return (
    <Section ref={section} style={seeking ? { minHeight: '100dvh', scrollMarginTop: 12 } : undefined}>
      <Head>
        <h2>{t('all')}</h2>
        <Segmented testId={ids.shelf.filter} label={t('filter')} value={filter} onChange={(f) => setShelf({ filter: f })} options={filters.map((f) => ({ ...f, count: books.filter(matches(f.value)).length }))} />
        <div className="search" data-open={searching || query !== ''}>
          <SearchField testId={ids.shelf.search} size="small" label={t('search')} placeholder={t('searchHint')} clearLabel={t('common:action.clear')} value={query} onChange={setQuery} />
        </div>
        <IconButton className="toggle" testId={ids.shelf.searchToggle} icon="search" label={t('search')} aria-expanded={searching} onClick={() => setShelf(searching ? { searching: false, query: '' } : { searching: true })} />
        <Pick
          className="sort"
          testId={ids.shelf.sort}
          label={t('sort')}
          value={sort}
          onChange={(v) => setShelf({ sort: v as typeof sort })}
          groups={[
            {
              options: [
                { value: 'recent', label: t('sortRecent') },
                { value: 'title', label: t('sortTitle') },
              ],
            },
          ]}
        />
      </Head>
      <div ref={grid}>
        {(shown.length > 0 || !query) && (
          <Grid style={{ '--columns': columns, '--gap': `${gap}px` } as CSSProperties}>
            {shown.map((b) => (
              <BookItem key={b.id} book={b} />
            ))}
            {!shown.length && <FootNote>{filter === 'audio' ? t('noAudiobooks') : t('noBooks')}</FootNote>}
          </Grid>
        )}
        {sentences.length > 0 && (
          <Found data-below={shown.length ? '' : undefined}>
            <h3>
              {t('foundTitle', { query })}
              <small>{t('foundCount', { count: sentences.length })}</small>
            </h3>
            <IndexList>
              {sentences.slice(0, allFound ? 200 : SHOWN).map((s) => {
                const { book, index } = s
                return (
                  <li key={`${book.id}/${s.id}`}>
                    <IndexRow look="found" data-testid={ids.shelf.foundItem} data-id={`${book.id}/${s.id}`} onClick={() => go(paths.read(book.id), { state: { sentenceId: s.id } })}>
                      <Seal face={faceOf(book)} size={32} />
                      <BookText as="b" lang={book.lang}>
                        <Marked parts={around(markText(s.text, query), book.lang.space)} />
                      </BookText>
                      <span>
                        <Marked parts={markText(s.translation, query)} />
                      </span>
                      <small>{t('common:sentenceNumber', { n: index + 1 })}</small>
                    </IndexRow>
                  </li>
                )
              })}
            </IndexList>
            {sentences.length > SHOWN && !allFound && (
              <Button testId={ids.shelf.foundAll} onClick={() => setShelf({ allFound: true })}>
                {t('foundAll', { count: sentences.length })}
              </Button>
            )}
          </Found>
        )}
        {incomplete && <Incomplete retry={retry} />}
        {query && !incomplete && !shown.length && !sentences.length && (
          <Nothing>
            <p>{t('notFound', { query })}</p>
            <Button testId={ids.shelf.lookUp} variant="tonal" size="large" icon="ask" onClick={() => ask(query)}>
              {t('common:action.lookUp')}
            </Button>
          </Nothing>
        )}
        {removed > 0 && !query && (
          <FootNote sx={{ mt: 9 }}>
            {t('removedSamples', { count: removed })}
            <Button
              testId={ids.shelf.restore}
              onClick={() => {
                const undo = run(restoreSamples({}))
                toast(t('restored', { count: removed }), { label: t('common:action.undo'), run: undo })
              }}
            >
              {t('restore')}
            </Button>
          </FootNote>
        )}
      </div>
    </Section>
  )
}
