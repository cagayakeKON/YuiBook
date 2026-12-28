import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import type { LookupRecord } from '@yuibook/shared'
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, clearLookups, faceOf, forgetLookup, getData, historyRef, lookupHistory, markText, run, setSettings, useData, useNativeLang } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { ellipsis, lineClamp, radius, role, typeSize } from '../../theme/index.ts'
import { ActionMenu, BookText, Button, Cover, Dialog, Icon, IconButton, Marked, Popup, Pressable, TextInput, toast, useBackLayer, useMenu } from '../../ui/index.ts'
import { Incomplete, useReadPassages } from '../finding/index.ts'
import { groupHistoryByDate } from './historyGroups.ts'
import { itemMeta, sourceOf } from './StandaloneHistory.tsx'
import { lookup } from './store.ts'
import { useLookupPhoto } from './useLookupPhoto.tsx'

const muted = role('on-surface-variant')
const primary = role('primary')
const rule = `1px solid color-mix(in srgb,${role('outline-variant')} 56%,transparent)`
const Home = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  '& > header': {
    display: 'flex',
    alignItems: 'center',
    background: 'var(--phone-header, transparent)',
    padding: '10px 10px 11px 21px',
    gap: 12,
    minHeight: 66,
    flex: 'none',
    '&[data-reading]': {
      gap: 6,
      paddingInline: 8,
      '& h1': { fontSize: typeSize.title, fontWeight: 650, letterSpacing: 0, flex: 'none' },
      '& .book-language': { paddingInline: 4, fontSize: typeSize.captionSmall, lineHeight: '18px', color: muted, overflowWrap: 'anywhere' },
    },
    '& h1': { margin: 0, fontSize: typeSize.pageTitle, fontWeight: 720, lineHeight: 1.35, letterSpacing: '-.03em' },
    '& > button:last-child': { marginLeft: 'auto', '& svg': { transform: 'rotate(90deg)' } },
    '& .lang': { display: 'flex', alignItems: 'center', gap: 3, minHeight: 44, minWidth: 0, fontSize: typeSize.captionSmall, color: muted, '& span': ellipsis },
  },
})
const Search = styled('form')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  padding: '6px 7px 6px 2px',
  gap: 2,
  minHeight: 59,
  margin: '3px clamp(12px,4.3vw,18px) 15px',
  borderRadius: radius.inner,
  background: role('paper'),
  border: `1px solid color-mix(in srgb,${primary} 12%,transparent)`,
  boxShadow: `0 4px 14px color-mix(in srgb,${primary} 6%,transparent)`,
  '&:focus-within': { borderColor: `color-mix(in srgb,${primary} 54%,transparent)` },
  '& .MuiInputBase-root': { background: 'transparent', boxShadow: 'none', padding: 0, minWidth: 0, flex: 1 },
  '& .MuiInputBase-input': { padding: '10px 0', fontSize: typeSize.body, lineHeight: '25px', caretColor: primary, '&::placeholder': { color: muted, opacity: 0.85 } },
  '& .choose': { borderRadius: radius.field, background: `color-mix(in srgb,${primary} 8%,${role('paper')})`, '--icon-fg': primary },
  '& .submit': { background: primary, '--icon-fg': role('on-primary') },
  '@media (max-width:350px)': { marginInline: 10 },
})
const Body = styled('div')({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollbarWidth: 'thin',
  padding: '0 clamp(15px,5.3vw,23px) 20px',
  '& h2': {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    margin: '7px 0 0',
    fontWeight: 550,
    minHeight: 44,
    fontSize: typeSize.bodySmall,
    lineHeight: 1.5,
    color: muted,
    '&:first-of-type': { marginTop: 0 },
    '&::after': { content: '""', height: 1, borderTop: rule, flex: '1 0 10px' },
    '& button': { order: 1, display: 'flex', alignItems: 'center', justifyContent: 'end', minWidth: 0, maxWidth: '54%', minHeight: 44, fontSize: typeSize.captionSmall, gap: 4, fontWeight: 400, '& span': ellipsis },
  },
  '& .empty': { display: 'grid', justifyItems: 'center', textAlign: 'center', gap: 8, padding: 'clamp(25px,9vh,70px) 10px 25px', color: muted, fontSize: typeSize.bodySmall, lineHeight: 1.7, '& b': { fontWeight: 550, color: role('on-surface'), fontSize: typeSize.subtitle }, '& svg': { marginBottom: 7 } },
  '& > p': { fontSize: typeSize.bodySmall, lineHeight: 1.65, margin: '9px 0 12px', color: muted },
  '& .searchFor': { minHeight: 48, width: '100%', display: 'flex', alignItems: 'center', gap: 8, color: primary, padding: '6px 10px', fontSize: typeSize.body, '& span': { ...lineClamp(2), overflowWrap: 'anywhere' } },
  '& mark': { color: primary, background: `linear-gradient(transparent 56%,color-mix(in srgb,${primary} 13%,transparent) 56%)` },
})
const Item = styled('div')({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  '& + &::before': { position: 'absolute', content: '""', inset: '0 0 auto 53px', borderTop: rule },
  '& > button:first-child': { display: 'flex', minWidth: 0, flex: 1, gap: 'clamp(10px,3.7vw,15px)', alignItems: 'center', padding: '10px 0', minHeight: 90, textAlign: 'left' },
  '& .copy': { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 },
  '& .main': { display: 'flex', alignItems: 'baseline', gap: 7, minWidth: 0, '& svg': { color: primary, alignSelf: 'center', flex: 'none' } },
  '& .term': { fontSize: typeSize.titleMedium, fontWeight: 550, lineHeight: 1.45, letterSpacing: '.01em', ...ellipsis },
  '& .long': { ...lineClamp(2), fontSize: typeSize.bodyLarge, fontWeight: 550, lineHeight: 1.55, overflowWrap: 'anywhere' },
  '& .reading': { ...ellipsis, fontSize: typeSize.captionSmall, lineHeight: 1.5, color: muted },
  '& .meaning': { ...ellipsis, color: muted, fontSize: typeSize.bodySmall, lineHeight: 1.55 },
  '& .stamp': { ...ellipsis, alignSelf: 'flex-start', marginTop: 9, maxWidth: '25%', fontSize: typeSize.captionSmall, fontVariantNumeric: 'tabular-nums', color: muted },
  '& .kind': { display: 'grid', placeItems: 'center', flex: 'none', width: 38, height: 42, borderRadius: radius.row, color: muted, background: `color-mix(in srgb,${muted} 6%,${role('paper')})`, '&[data-photo]': { background: `color-mix(in srgb,${role('accent')} 13%,${role('paper')})`, color: role('accent') } },
})
const Thumbnail = styled(Cover)({ flex: 'none', width: 38, height: 54, borderRadius: '3px 5px 5px 3px', boxShadow: '0 2px 5px #22153520' })
const Options = styled('div')({
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  '& > header': { display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 54, '& h2': { fontSize: typeSize.subtitle, fontWeight: 600, margin: 0 } },
  '& > button': { borderTop: rule, borderRadius: 0, display: 'flex', alignItems: 'center', gap: 14, width: '100%', minHeight: 55, padding: '7px 0', fontSize: typeSize.body, overflowWrap: 'anywhere', '&[aria-pressed=true]': { color: primary, fontWeight: 600 }, '& svg:last-child': { marginLeft: 'auto' } },
})
type Entry = { item: LookupRecord; meta: ReturnType<typeof itemMeta>; source: string }
const iconOf = (key: string) => (key === 'all' ? 'list' : key === 'image' ? 'scanPhoto' : 'search')
const matches = (e: Entry, q: string) => [e.item.query, e.meta.reading, e.item.meaning].some((text) => text.toLowerCase().includes(q))
const HISTORY_BATCH = 40
const PASSAGE_BATCH = 10

function Row({ entry, q, editing, clock }: { entry: Entry; q: string; editing: boolean; clock: Intl.DateTimeFormat }) {
  const { t } = useTranslation(['lookup', 'common'])
  const native = useNativeLang()
  const {
    item,
    meta: { book, reading, kind, saved },
    source,
  } = entry
  const extra = item.explainLang && item.explainLang !== native ? nativeLanguages.find((l) => l.code === item.explainLang)?.label : ''
  const long = kind === 'sentence' || kind === 'image' || item.query.length > 8
  return (
    <Item>
      <Pressable data-testid={ids.lookup.history} data-id={item.query} aria-label={[item.query, reading, item.meaning, book?.title, extra, saved && t('common:action.saved')].filter(Boolean).join(' · ')} onClick={() => lookup.open(historyRef(getData(), item), { history: item, localOnly: true })}>
        {book ? (
          <Thumbnail face={faceOf(book)} />
        ) : (
          <span className="kind" data-photo={kind === 'image' ? '' : undefined}>
            <Icon name={iconOf(source)} size={21} />
          </span>
        )}
        <span className="copy">
          <span className="main">
            <BookText as="span" lang={item.lang} className={long ? 'long' : 'term'}>
              <Marked parts={markText(item.query, q)} />
            </BookText>
            {reading && (
              <BookText as="span" lang={item.lang} className="reading">
                <Marked parts={markText(reading, q)} />
              </BookText>
            )}
            {saved && <Icon name="bookmark" size={15} filled />}
          </span>
          {(item.meaning || extra) && (
            <span className="meaning">
              <Marked parts={markText([item.meaning, extra].filter(Boolean).join(' · '), q)} />
            </span>
          )}
        </span>
        {!editing && !!item.lookedAt && <span className="stamp">{clock.format(item.lookedAt)}</span>}
      </Pressable>
      {editing && <IconButton testId={ids.lookup.historyRemove} data-id={item.query} icon="delete" label={t('history.remove', { query: item.query })} onClick={() => toast(t('history.removed', { query: item.query.slice(0, 32) }), { label: t('common:action.undo'), run: run(forgetLookup({ id: item.id })) })} />}
    </Item>
  )
}

export function Passages({ query, source }: { query: string; source: string }) {
  const { t } = useTranslation('lookup')
  const [limit, setLimit] = useState(PASSAGE_BATCH)
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 135)
    return () => clearTimeout(timer)
  }, [query])
  const q = settled === query ? query : ''
  const { list, incomplete, retry } = useReadPassages(q, source)
  if (!list.length && !incomplete) return null
  return (
    <>
      <h2>{t('phone.read')}</h2>
      {incomplete && <Incomplete retry={retry} />}
      {list.slice(0, limit).map((hit) => (
        <Item key={`${hit.book.id}/${hit.id}`}>
          <Pressable data-testid={ids.lookup.passage} data-id={`${hit.book.id}/${hit.id}`} onClick={() => lookup.open({ type: 'sentence', bookId: hit.book.id, sentenceId: hit.id }, { localOnly: true })}>
            <Thumbnail face={faceOf(hit.book)} />
            <span className="copy">
              <BookText as="span" className="long" lang={hit.book.lang}>
                <Marked parts={markText(hit.text, q)} />
              </BookText>
              {hit.translation && (
                <span className="meaning">
                  <Marked parts={markText(hit.translation, q)} />
                </span>
              )}
            </span>
            <BookText as="span" className="stamp" lang={hit.book.lang}>
              {hit.book.title}
            </BookText>
          </Pressable>
        </Item>
      ))}
      {list.length > limit && (
        <Button testId={ids.lookup.morePassages} onClick={() => setLimit((n) => n + PASSAGE_BATCH)}>
          {t('phone.more')}
        </Button>
      )}
    </>
  )
}

export interface SearchPosition {
  source: string
  top: number
  limit: number
}
interface PhoneLookupHomeProps {
  reading: { book: Book; close(): void } | undefined
  quote?: import('react').ReactNode
  draft: string
  setDraft(value: string): void
  inputRef: RefObject<HTMLTextAreaElement | null>
  position: RefObject<SearchPosition>
}
export function PhoneLookupHome({ draft, setDraft, inputRef, position, quote, reading }: PhoneLookupHomeProps) {
  const { t, i18n } = useTranslation(['lookup', 'common'])
  const preferred = useNativeLang()
  const language = useMenu()
  const sources = useMenu()
  const menu = useMenu()
  const bookId = reading?.book.id ?? null
  const code = reading?.book.record.explainLang ?? preferred
  const languageName = nativeLanguages.find((l) => l.code === code)?.label ?? code
  const photo = useLookupPhoto(bookId)
  const [focused, setFocused] = useState(false)
  const [manage, setManage] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [limit, setLimit] = useState(position.current.limit)
  const [origin, setOrigin] = useState(position.current.source)
  const body = useRef<HTMLDivElement>(null)
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const entries = useMemo(
    () =>
      lookupHistory({ library, records }).map((item) => {
        const meta = itemMeta(item)
        return { item, meta, source: sourceOf(meta) }
      }),
    [library, records],
  )
  const books = useMemo(() => {
    const seen = new Map<string, Book>()
    for (const {
      source,
      meta: { book },
    } of entries)
      if (book) seen.set(source, book)
    for (const b of library.books) if (records.progress.get(b.id)?.sentenceId) seen.set(`book/${b.id}`, b)
    return seen
  }, [entries, library, records])
  const source = origin.startsWith('book/') && !books.has(origin) ? 'all' : origin
  const sourceLabel = (key: string) => books.get(key)?.title ?? t(key === 'image' ? 'phone.image' : key === 'text' ? 'phone.text' : 'phone.source')
  const q = draft.trim()
  const active = !!draft || focused
  const filtered = entries.filter((e) => (source === 'all' || e.source === source) && (!q || matches(e, q.toLowerCase())))
  const visible = filtered.slice(0, limit)
  const byId = new Map(visible.map((e) => [e.item.id, e]))
  const groups = groupHistoryByDate(
    visible.map((e) => e.item),
    { today: t('history.today'), yesterday: t('history.yesterday'), undated: t('history.undated'), locale: i18n.language },
  )
  const clock = useMemo(() => new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), [i18n.language])
  const resetScroll = () => {
    position.current.top = 0
    position.current.limit = HISTORY_BATCH
    if (body.current) body.current.scrollTop = 0
    setLimit(HISTORY_BATCH)
  }
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = position.current.top
  }, [position])
  const select = (key: string) => {
    position.current.source = key
    setOrigin(key)
    resetScroll()
  }
  const change = (next: string) => {
    setDraft(next)
    resetScroll()
  }
  const exit = () => {
    if (manage) setManage(false)
    else {
      change('')
      inputRef.current?.blur()
      setFocused(false)
    }
  }
  useBackLayer(!!draft || manage, exit)
  const submit = () => {
    if (q) void lookup.ask(q, { bookId })
  }
  const control = (
    <Pressable data-testid={ids.lookup.source} aria-haspopup="dialog" onClick={sources.open}>
      <span>{sourceLabel(source)}</span>
      <Icon name="chevronDown" size={16} />
    </Pressable>
  )
  const startManage = () => {
    select('all')
    change('')
    setManage(true)
  }
  const clear = () => {
    setConfirm(false)
    setManage(false)
    toast(t('history.cleared', { count: entries.length }), { label: t('common:action.undo'), run: run(clearLookups({})) })
  }
  return (
    <Home data-testid={ids.lookup.home}>
      <header data-reading={reading ? '' : undefined}>
        {reading && <IconButton testId={ids.lookup.close} icon="back" label={t('toReading')} onClick={reading.close} />}
        <h1>{t('title')}</h1>
        {reading ? (
          <span className="book-language" data-testid={ids.lookup.language}>
            {t('bookLanguage', { language: languageName })}
          </span>
        ) : (
          <Pressable data-testid={ids.lookup.language} className="lang" aria-haspopup="dialog" aria-label={t('explainIn', { language: languageName })} onClick={language.open}>
            <span>{t('phone.language', { language: languageName })}</span>
            <Icon name="chevronDown" size={14} />
          </Pressable>
        )}
        {manage ? (
          <Button testId={ids.lookup.historyDone} onClick={exit}>
            {t('phone.done')}
          </Button>
        ) : (
          <IconButton testId={ids.lookup.historyOptions} icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={menu.open} />
        )}
        <ActionMenu control={menu} label={t('common:action.more')} groups={[[{ testId: ids.lookup.historyManage, icon: 'clock', label: t('phone.manage'), onSelect: startManage }]]} />
      </header>
      <Search
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <IconButton testId={ids.lookup.searchLead} icon={active ? 'back' : 'search'} label={t(active ? 'phone.reset' : 'phone.search')} onMouseDown={(e) => e.preventDefault()} onClick={() => (active ? exit() : inputRef.current?.focus())} />
        <TextInput
          testId={ids.lookup.input}
          label={t('ask.label')}
          inputRef={inputRef}
          multiline
          maxRows={6}
          value={draft}
          placeholder={t('ask.hintComposer')}
          onChange={change}
          onFocus={() => {
            setFocused(true)
            setManage(false)
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
            if (e.key === 'Escape') {
              e.preventDefault()
              exit()
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          input={{ autoCapitalize: 'off', spellCheck: false, enterKeyHint: 'search' }}
        />
        {!!draft && (
          <IconButton
            testId={ids.lookup.searchClear}
            icon="close"
            label={t('phone.clearInput')}
            onClick={() => {
              change('')
              inputRef.current?.focus()
            }}
          />
        )}
        {q ? <IconButton className="submit" testId={ids.lookup.submit} icon="send" type="submit" label={t('ask.submit')} /> : <IconButton testId={ids.lookup.image} icon="scanPhoto" label={t('ask.image')} className="choose" onClick={photo.pick} />}
      </Search>
      {photo.nodes}
      <Body
        ref={body}
        data-testid={ids.lookup.historyView}
        onScroll={(e) => {
          position.current.top = e.currentTarget.scrollTop
        }}
      >
        {!manage && !q && quote}
        {manage && (
          <h2>
            {t('phone.manage')}
            {entries.length > 0 && (
              <Button testId={ids.lookup.historyClear} onClick={() => setConfirm(true)}>
                {t('history.clearShort')}
              </Button>
            )}
          </h2>
        )}
        {!manage && q && (
          <h2>
            {t('phone.match', { count: filtered.length })}
            {control}
          </h2>
        )}
        {!manage && !q && !filtered.length && !!entries.length && (
          <h2>
            {t('history.allTitle')}
            {control}
          </h2>
        )}
        {!filtered.length &&
          (q || entries.length ? (
            <p data-testid={ids.lookup.historyEmpty}>{t(q ? 'history.noMatch' : 'phone.noSource')}</p>
          ) : (
            <div data-testid={ids.lookup.historyEmpty} className="empty">
              <Icon name="clock" size={32} />
              <b>{t('history.empty')}</b>
              {t('phone.empty')}
            </div>
          ))}
        {groups.map((group, n) => (
          <section key={group.key}>
            {!q && (
              <h2>
                {group.label}
                {!n && !manage && control}
              </h2>
            )}
            {group.items.map((item) => {
              const entry = byId.get(item.id)
              return entry && <Row key={item.id} entry={entry} q={q} editing={manage} clock={clock} />
            })}
          </section>
        ))}
        {filtered.length > limit && (
          <Button
            testId={ids.lookup.moreHistory}
            onClick={() => {
              position.current.limit = limit + HISTORY_BATCH
              setLimit(position.current.limit)
            }}
          >
            {t('phone.more')}
          </Button>
        )}
        {q && source !== 'text' && source !== 'image' && <Passages key={q + source} query={q} source={source} />}
        {q && !filtered.length && (
          <Pressable data-testid={ids.lookup.matchAsk} className="searchFor" onClick={submit}>
            <Icon name="send" />
            <span>{t('phone.submit', { query: q })}</span>
          </Pressable>
        )}
      </Body>
      <Popup phoneSheet="content" control={language} label={t('phone.languageLabel')} testId={ids.lookup.pickLanguage}>
        <Options>
          <header>
            <h2>{t('phone.languageLabel')}</h2>
            <IconButton testId={ids.lookup.languageClose} icon="close" label={t('common:action.close')} onClick={language.close} />
          </header>
          {nativeLanguages.map((l) => (
            <Pressable
              key={l.code}
              data-testid={ids.lookup.languageOption}
              data-id={l.code}
              aria-pressed={preferred === l.code}
              onClick={() => {
                setSettings({ nativeLang: l.code })
                language.close()
              }}
            >
              {l.label}
              {preferred === l.code && <Icon name="check" />}
            </Pressable>
          ))}
        </Options>
      </Popup>
      <Popup phoneSheet="content" control={sources} label={t('phone.source')} testId={ids.lookup.sources}>
        <Options>
          <header>
            <h2>{t('phone.source')}</h2>
            <IconButton testId={ids.lookup.sourceClose} icon="close" label={t('common:action.close')} onClick={sources.close} />
          </header>
          {['all', ...books.keys(), 'text', 'image'].map((k) => {
            const b = books.get(k)
            return (
              <Pressable
                key={k}
                data-testid={ids.lookup.sourceOption}
                data-id={k}
                aria-pressed={source === k}
                onClick={() => {
                  select(k)
                  sources.close()
                }}
              >
                {b ? <Thumbnail face={faceOf(b)} style={{ width: 26, height: 37 }} /> : <Icon name={iconOf(k)} />}
                {sourceLabel(k)}
                {source === k && <Icon name="check" />}
              </Pressable>
            )
          })}
        </Options>
      </Popup>
      <Dialog
        testId={ids.lookup.historyConfirm}
        open={confirm}
        title={t('phone.clear')}
        onClose={() => setConfirm(false)}
        size="small"
        actions={
          <>
            <Button testId={ids.lookup.historyCancel} onClick={() => setConfirm(false)}>
              {t('common:action.cancel')}
            </Button>
            <Button testId={ids.lookup.historyClearConfirm} variant="filled" onClick={clear}>
              {t('history.clear')}
            </Button>
          </>
        }
      >
        {t('phone.keep')}
      </Dialog>
    </Home>
  )
}
