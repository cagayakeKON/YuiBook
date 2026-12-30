import { styled } from '@mui/material/styles'
import { defaultLanguage, languages } from '@yuibook/languages'
import { type CSSProperties, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { around, type Book, faceOf, findBooks, markText, percentOf, positionOf, recentBooks, removedSamples, restoreSamples, run, setSettings, stripLengths, useData, useDataShallow, useSettings } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { elevation, lineClamp, radius, role, SAFE_TOP, seedForThemeColor, typeSize } from '../../theme/index.ts'
import { BookText, Button, Cover, FootNote, faceStyle, holdable, Icon, IconButton, IndexList, IndexRow, Nothing, Pick, Pressable, Seal, SearchField, Section, SectionHead, Segmented, Strip, toast, useBackLayer, useLongPress, useThemeColorPreview, useWidth } from '../../ui/index.ts'
import { CloudBadge, CloudText } from '../cloud/index.ts'
import { Incomplete, useFound } from '../finding/index.ts'
import { openImport } from '../import/index.ts'
import { InlineText } from '../inline/index.ts'
import { useAsk } from '../lookup/index.ts'
import { bookActions } from './actions.ts'
import { shelfColumns } from './columns.ts'
import { ImportState } from './ImportState.tsx'
import { PhoneFilters, PhoneGrid, PhoneTile, readingStatus } from './PhoneLibrary.tsx'
import { SavedSection } from './Saved.tsx'
import { endShelfSearch, type ShelfFilter, setShelf, shelfResults, startShelfSearch, useShelf } from './store.ts'

const matches = (filter: ShelfFilter) => (book: Book) => filter === 'all' || (filter === 'audio' ? book.recording !== null : book.lang.code === filter)

const Head = styled(SectionHead)(({ theme }) => ({
  '& > h2': { marginRight: 0, whiteSpace: 'nowrap' },
  '& > .search': { flex: '1 1 180px', maxWidth: 264, marginLeft: 'auto', '& > *': { width: '100%' } },
  '& > .tools': { display: 'flex', alignItems: 'center', gap: 4, marginRight: -8 },
  '& .toggle': { display: 'none' },
  '& .toggle[aria-expanded=true]': { display: 'inline-flex' },
  // 一行放不下时分成两行：标题和排序在上面，分类和搜索在下面。标题永远不折
  [theme.containerQueries('page').down(1000)]: {
    rowGap: 6,
    '&::before': { content: '""', order: 2, flex: '0 0 100%' },
    '& > .tools': { order: 1, marginLeft: 'auto' },
    '& > .MuiToggleButtonGroup-root': { order: 3 },
    '& > .search': { order: 4, maxWidth: 'none' },
  },
  // 再窄，搜索收成一个按钮，点开后占满下一行。放大镜和关闭在最右边，点开以后还在原来的位置
  [theme.containerQueries('page').down(620)]: {
    '& > .MuiToggleButtonGroup-root': { width: '100%' },
    '& .toggle': { display: 'inline-flex' },
    '& > .search': { display: 'none', flexBasis: '100%' },
    '& > .search[data-open=true]': { display: 'flex' },
  },
}))
const Grid = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: '32px var(--gap)' })
const Item = styled('article')(({ theme }) => ({
  ...holdable,
  width: 'calc((100% - var(--gap)*(var(--columns) - 1))/var(--columns) - .1px)',
  position: 'relative',
  // 句子条有一段一段的和一整条的，占一样高，下面的书名才在同一条线上
  '& > [data-strip]': { display: 'grid', alignItems: 'center', height: 10, marginTop: 12 },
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
  '& ul': { maxWidth: 960 },
  '& li > button > small': { gridColumn: 2, gridRow: 3, marginTop: 3, fontSize: typeSize.captionSmall, display: 'flex', gap: 8, '& > span': { ...lineClamp(1), whiteSpace: 'normal', minWidth: 0, overflowWrap: 'anywhere' }, '& > em': { fontStyle: 'normal', flexShrink: 0 } },
  '& > h2, & > h3': { fontWeight: 500, fontSize: typeSize.bodyLarge, lineHeight: '24px', marginBottom: 8, '& > small': { fontSize: typeSize.caption, fontWeight: 400, color: role('on-surface-variant'), marginLeft: 12 } },
  '& > button': { marginTop: 12 },
})

function BookItem({ book }: { book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const face = faceOf(book)
  const at = useData((s) => positionOf(s, book))
  const themeColor = useSettings((s) => s.themeColor)
  const previewColor = useThemeColorPreview((s) => s.color)
  const fixedColor = seedForThemeColor(previewColor ?? themeColor) !== null
  const hold = useLongPress()
  return (
    <Item data-testid={ids.shelf.book} data-id={book.id} data-anchor={book.id} style={fixedColor ? undefined : faceStyle(face)} {...hold(bookActions.at(book.id))}>
      <Front>
        <CoverButton data-testid={ids.shelf.bookCover} data-id={book.id} aria-label={t('open', { title: book.title })} onClick={(e) => go(paths.read(book.id), { book: book.id, from: e.currentTarget.querySelector('span') })}>
          <Cover face={face} morph={book.id} />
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
            {book.record.sample && t('sample')}
            {book.record.sample && book.author && ' · '}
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
export function Library({ phone = false }: { phone?: boolean }) {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()
  const ask = useAsk()
  const { filter, query, searching, limit, beforeSearch, phoneSort, phoneStatus, list } = useShelf(useShallow(({ filter, query, searching, limit, beforeSearch, phoneSort, phoneStatus, list }) => ({ filter, query, searching, limit, beforeSearch, phoneSort, phoneStatus, list })))
  const books = useData((s) => s.library.books)
  const hideSamples = useSettings((s) => s.hideSampleBooks)
  const recent = useDataShallow(recentBooks)
  const removed = useData(removedSamples)
  const [grid, width] = useWidth('shelf-library')
  const order = phoneSort
  const status = phoneStatus
  const positions = useDataShallow((s) => (status !== 'all' || order === 'progress' ? s.library.books.map((b) => positionOf(s, b)) : []))
  const listed = useMemo(() => {
    const ranks = new Map(recent.map((b, i) => [b, i]))
    const rank = (b: Book) => ranks.get(b) ?? recent.length
    const byBook = new Map(books.map((b, i) => [b, positions[i] ?? -1]))
    const at = (b: Book) => byBook.get(b) ?? -1
    return books
      .filter((b) => !hideSamples || !b.record.sample)
      .filter(matches(filter))
      .filter((b) => status === 'all' || readingStatus(b, at(b)) === status)
      .sort((a, b) => {
        if (order === 'title' || order === 'author') return a[order].localeCompare(b[order], defaultLanguage.code)
        if (order === 'progress') return percentOf(b, at(b)) - percentOf(a, at(a))
        return rank(a) - rank(b)
      })
  }, [books, filter, order, status, positions, recent, hideSamples])
  const shown = findBooks(listed, query)
  const { list: sentences, incomplete, retry } = useFound(listed, query)
  const { rows, next } = shelfResults(sentences, limit)
  const { columns, gap } = shelfColumns(width, query ? listed.length : shown.length, width < 580)
  const filters: { value: ShelfFilter; label: string }[] = [{ value: 'all', label: t('filterAll') }, ...languages.map(({ code }) => ({ value: code, label: t(`common:language.${code as keyof typeof import('@yuibook/locales').resources['zh-Hans']['common']['language']}`) })), { value: 'audio', label: t('audiobooks') }]
  // 一开始找，就把搜索框移到最上面，下面全留给结果。窄的屏幕上键盘会占掉一半，点开搜索框就移
  const section = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const seeking = searching || query.trim() !== ''
  const wasSearching = useRef(false)
  const handled = useRef('')
  useBackLayer(searching, endShelfSearch)
  useEffect(() => {
    // 去看了一会儿书再回来，不是又点开一次：还停在原来的地方，也不弹出键盘
    const step = `${seeking}/${searching}`
    if (handled.current === step) return
    handled.current = step
    if (searching) input.current?.focus({ preventScroll: true })
    if (seeking) section.current?.scrollIntoView({ block: 'start', behavior: searching || prefersReducedMotion() ? 'auto' : 'smooth' })
    else if (!phone && wasSearching.current) section.current?.closest('main')?.scrollTo({ top: beforeSearch })
    wasSearching.current = searching
  }, [seeking, searching, beforeSearch, phone])
  const setQuery = (q: string) => setShelf({ query: q, limit: 8 })
  const visible = books.filter((b) => !hideSamples || !b.record.sample)
  const search = <SearchField onEscape={endShelfSearch} inputRef={input} testId={ids.shelf.search} size="small" label={t('search')} placeholder={t('searchHint')} clearLabel={t('common:action.clear')} value={query} onChange={setQuery} />
  const reset = () => setShelf({ filter: 'all', phoneStatus: 'all', query: '', limit: 8 })
  const FoundHeading = phone ? 'h2' : 'h3'
  return (
    <Section
      ref={section}
      data-testid={phone ? ids.shelf.library : undefined}
      style={phone ? { scrollSnapAlign: 'start', minHeight: 'var(--view)', marginTop: 0, padding: '14px clamp(16px,5cqw,28px) 32px', background: 'var(--ground)' } : seeking ? { minHeight: '100dvh', scrollMarginTop: `calc(12px + ${SAFE_TOP})` } : undefined}
    >
      {phone ? (
        <>
          {seeking && <div style={{ display: 'grid', marginBottom: 10 }}>{search}</div>}
          <PhoneFilters filters={filters} count={shown.length} />
        </>
      ) : (
        <Head>
          <h2>{t('all')}</h2>
          <Segmented testId={ids.shelf.filter} label={t('filter')} value={filter} onChange={(f) => setShelf({ filter: f, limit: 8 })} options={filters.map((f) => ({ ...f, count: visible.filter(matches(f.value)).length }))} />
          <div className="search" data-open={searching || query !== ''}>
            {search}
          </div>
          <div className="tools">
            <Pick
              testId={ids.shelf.status}
              label={t('status')}
              value={phoneStatus}
              groups={[
                {
                  options: [
                    { value: 'all', label: t('status') },
                    { value: 'ongoing', label: t('ongoing') },
                    { value: 'unread', label: t('unread') },
                    { value: 'finished', label: t('readAll') },
                  ],
                },
              ]}
              onChange={(v) => setShelf({ phoneStatus: v as typeof phoneStatus, limit: 8 })}
            />
            <IconButton testId={ids.shelf.view} icon={list ? 'grid' : 'list'} label={t(list ? 'grid' : 'list')} onClick={() => setShelf({ list: !list })} />
            <Pick
              testId={ids.shelf.sort}
              label={t('sort')}
              value={order}
              onChange={(v) => setShelf({ phoneSort: v as typeof order })}
              groups={[
                {
                  options: [
                    { value: 'recent', label: t('sortRecent') },
                    { value: 'title', label: t('sortTitle') },
                    { value: 'author', label: t('sortAuthor') },
                    { value: 'progress', label: t('sortProgress') },
                  ],
                },
              ]}
            />
            <IconButton className="toggle" testId={ids.shelf.searchToggle} icon={searching ? 'close' : 'search'} label={searching ? t('common:action.close') : t('search')} aria-expanded={searching} onClick={searching ? endShelfSearch : startShelfSearch} />
          </div>
        </Head>
      )}
      {!phone && status !== 'all' && (
        <FootNote sx={{ mb: 2 }}>
          {t('count', { count: shown.length })}{' '}
          <Button testId={ids.shelf.clearFilters} onClick={reset}>
            {t('resetFilters')}
          </Button>
        </FootNote>
      )}
      <div ref={grid}>
        {query.trim() && shown.length > 0 && <FootNote sx={{ mb: 2 }}>{t('titleMatches', { count: shown.length })}</FootNote>}
        {(shown.length > 0 || !query) &&
          (phone || list ? (
            <PhoneGrid data-list={list ? '' : undefined}>
              {shown.map((b) => (
                <PhoneTile key={b.id} book={b} list={list} />
              ))}
              {!shown.length && (
                <FootNote>
                  {filter === 'audio' ? t('noAudiobooks') : t('noBooks')}
                  {phone && (filter !== 'all' || status !== 'all') && (
                    <Button testId={ids.shelf.clearFilters} onClick={reset}>
                      {t('resetFilters')}
                    </Button>
                  )}
                </FootNote>
              )}
            </PhoneGrid>
          ) : (
            <Grid style={{ '--columns': columns, '--gap': `${gap}px` } as CSSProperties}>
              {shown.map((b) => (
                <BookItem key={b.id} book={b} />
              ))}
              {!shown.length && <FootNote>{filter === 'audio' ? t('noAudiobooks') : t('noBooks')}</FootNote>}
            </Grid>
          ))}
        {sentences.length > 0 && (
          <Found data-below={shown.length ? '' : undefined}>
            <FoundHeading>
              {t('foundTitle', { query })}
              <small>{t('foundCount', { count: sentences.length, shown: rows.length })}</small>
            </FoundHeading>
            <IndexList>
              {rows.map((s) => {
                const { book, index } = s
                return (
                  <li key={`${book.id}/${s.id}`} data-anchor={`${book.id}/${s.id}`}>
                    <IndexRow look="found" data-testid={ids.shelf.foundItem} data-id={`${book.id}/${s.id}`} onClick={() => go(paths.read(book.id), { state: { sentenceId: s.id, source: 'search' } })}>
                      <Seal face={faceOf(book)} size={32} />
                      <BookText as="b" lang={book.lang}>
                        <InlineText place={{ book, index: s.index }} parts={around(markText(s.text, query), book.lang.space)} />
                      </BookText>
                      <span>
                        <InlineText place={{ book, index: s.index }} translated parts={markText(s.translation, query)} />
                      </span>
                      <small>
                        <span>{[book.title, book.chapterAt(index)?.title || book.section].filter(Boolean).join(' · ')}</span>
                        <em>{t('common:sentenceNumber', { n: index + 1 })}</em>
                      </small>
                    </IndexRow>
                  </li>
                )
              })}
            </IndexList>
            {next !== null && (
              <Button testId={ids.shelf.foundAll} edge="start" onClick={() => setShelf({ limit: next })}>
                {t('foundAll')}
              </Button>
            )}
          </Found>
        )}
        {incomplete && <Incomplete retry={retry} />}
        {query && !incomplete && !shown.length && !sentences.length && (
          <Nothing>
            <p>{t('notFound', { query })}</p>
            <Button testId={ids.shelf.clearFilters} onClick={reset}>
              {t('resetFilters')}
            </Button>
            <Button testId={ids.shelf.importHere} onClick={() => openImport()}>
              {t('common:nav.import')}
            </Button>
            <Button testId={ids.shelf.lookUp} variant="tonal" size="large" icon="ask" onClick={() => ask(query)}>
              {t('common:action.lookUp')}
            </Button>
          </Nothing>
        )}
        {phone && !seeking && filter === 'all' && status === 'all' && <SavedSection phone />}
        {/* 示例书收起来还是放出来，不常用，放在封面的后面，不挡在标题和书中间 */}
        {!query && books.some((b) => b.record.sample) && (
          <FootNote sx={{ mt: shown.length && !phone ? 7 : 2 }}>
            <Button
              testId={ids.shelf.samples}
              edge="start"
              onClick={() => {
                setSettings({ hideSampleBooks: !hideSamples })
                setShelf({ limit: 8 })
              }}
            >
              {hideSamples ? t('showSamples') : t('hideSamples')}
            </Button>
          </FootNote>
        )}
        {removed > 0 && !query && (
          <FootNote sx={{ mt: books.some((b) => b.record.sample) ? 2 : 9 }}>
            {t('removedSamples', { count: removed })}
            <Button
              testId={ids.shelf.restore}
              onClick={() => {
                setSettings({ hideSampleBooks: false })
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
