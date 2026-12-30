import { styled } from '@mui/material/styles'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allFavorites, around, type Book, brief, favoriteTarget, markText, useData } from '../../data/index.ts'
import { shouldFocus } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Floating, Icon, IconButton, Pressable, SearchField } from '../../ui/index.ts'
import { Incomplete, useFound } from '../finding/index.ts'
import { InlineText } from '../inline/index.ts'
import { useAsk } from '../lookup/index.ts'
import { SaveButton } from '../saving/index.ts'
import { findPage } from './findLimit.ts'
import { reader } from './store.ts'

const Root = styled(Floating)({
  right: 'min(calc(var(--panel) + 14px),calc(100vw - 432px))',
  top: 72,
  width: 'min(420px,calc(100vw - 24px))',
  maxHeight: 'min(640px,calc(100dvh - 180px))',
  display: 'flex',
  flexDirection: 'column',
  padding: '10px 10px 0',
  overflow: 'hidden',
  // 面板本身就是白纸，输入框选中时也保持灰底
  '& > header': { flex: 'none', display: 'flex', alignItems: 'center', gap: 4 },
  '&& > header > .MuiInputBase-root': { flex: 1, minWidth: 0, minHeight: 48, fontSize: typeSize.body, '&.Mui-focused': { background: role('surface-container') } },
  '&[data-tall]': { right: 12, top: 64, maxHeight: 'max(148px,calc(100dvh - max(200px,var(--keyboard) + 78px)))' },
  '@media (max-height:480px)': { top: 60, maxHeight: 'calc(100dvh - 76px)' },
  // 找到很多时，最后一行慢慢变淡，不被面板的下边切断
  '&::after': { content: '""', position: 'absolute', inset: 'auto 0 0', height: 20, pointerEvents: 'none', background: `linear-gradient(transparent,${role('paper')})` },
})
const List = styled('div')({ flex: 1, minHeight: 0, overflow: 'hidden auto', scrollbarWidth: 'thin', paddingBottom: 18, '& > p': { padding: '12px 12px 6px', fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') }, '& li': { display: 'flex', alignItems: 'center' } })
const Row = styled(Pressable)({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  gap: 12,
  padding: '9px 12px',
  minHeight: 52,
  borderRadius: corner.control,
  '& > small': { flex: 'none', minWidth: 24, fontSize: typeSize.caption, lineHeight: '28px', fontWeight: 500, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums', textAlign: 'right' },
  '& > span': { flex: 1, minWidth: 0, overflowWrap: 'anywhere' },
  '& b': { fontSize: typeSize.bodyLarge, lineHeight: '28px', fontWeight: 600, ...lineClamp(2) },
  '& i, & em': { display: 'block', fontSize: typeSize.caption, lineHeight: '22px', ...ellipsis },
  '& i': { color: role('on-surface-variant') },
  '& em > svg': { display: 'inline-block', width: 15, height: 15, verticalAlign: -2, marginRight: 6 },
  '& mark': { color: role('primary'), background: role('primary-container'), borderRadius: corner.joint, boxShadow: `0 0 0 2px ${role('primary-container')}` },
})

/** 在这本书里找一句话；还没有输入时，列出这本书里收藏过的 */
export function FindInBook({ book, tall, query, onQuery, onGo }: { book: Book; tall: boolean; query: string; onQuery(query: string): void; onGo(sentenceId: string, word: number | null, source?: 'search'): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const [pages, setPages] = useState(1)
  const list = useRef<HTMLDivElement>(null)
  const change = (value: string) => {
    setPages(1)
    if (list.current) list.current.scrollTop = 0
    onQuery(value)
  }
  const input = useRef<HTMLInputElement>(null)
  const ask = useAsk(book.id)
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  // 触屏上不抢焦点，免得键盘盖住列表
  useEffect(() => {
    if (shouldFocus()) input.current?.focus()
  }, [])
  const q = query.trim()
  const only = useMemo(() => [book], [book])
  const { list: found, incomplete, retry } = useFound(only, q)
  const { rows, more, batched } = findPage(found, pages)
  const saved = q
    ? []
    : allFavorites({ library, records })
        .flatMap((f) => (f.place && f.book === book ? [{ ...f, place: f.place }] : []))
        .sort((a, b) => a.place.index - b.place.index || Number(b.kind === 'sentence') - Number(a.kind === 'sentence'))
  return (
    <Root role="dialog" aria-label={t('find')} data-testid={ids.reader.findPanel} data-state={incomplete ? 'error' : q ? (found.length ? 'ready' : 'empty') : saved.length ? 'ready' : 'empty'} data-tall={tall ? '' : undefined}>
      <header>
        <SearchField testId={ids.reader.findInput} label={t('find')} placeholder={t('find')} value={query} onChange={change} clearLabel={t('common:action.clear')} inputRef={input} />
        <IconButton testId={ids.reader.findClose} icon="chevronDown" size="medium" label={t('collapse')} onClick={reader.quiet} />
      </header>
      <List ref={list}>
        {q ? (
          <>
            {incomplete && <Incomplete retry={retry} />}
            {(found.length > 0 || !incomplete) && (
              <p role="status" data-testid={ids.reader.findCount}>
                {batched ? t('inBook.showing', { shown: rows.length, total: found.length }) : found.length ? t('inBook.found', { count: found.length }) : t('inBook.none', { query: q })}
              </p>
            )}
            {!found.length && !incomplete && (
              <Button testId={ids.reader.findLookUp} variant="tonal" icon="ask" onClick={() => ask(q)} sx={{ m: '6px 12px 8px' }}>
                {t('common:action.lookUp')}
              </Button>
            )}
          </>
        ) : (
          <p>{saved.length ? t('inBook.saved', { count: saved.length }) : t('inBook.empty')}</p>
        )}
        <ul>
          {rows.map((s) => (
            <li key={s.id}>
              <Row data-testid={ids.reader.findItem} data-id={s.id} onClick={() => onGo(s.id, null, 'search')}>
                <small>{s.index + 1}</small>
                <span>
                  <BookText as="b" lang={book.lang}>
                    <InlineText place={{ book, index: s.index }} parts={around(markText(s.text, q), book.lang.space)} />
                  </BookText>
                  {s.translation && (
                    <i>
                      <InlineText place={{ book, index: s.index }} translated parts={around(markText(s.translation, q), '')} />
                    </i>
                  )}
                </span>
              </Row>
            </li>
          ))}
          {saved.map((f) => {
            const s = book.sentences[f.place.index]
            const word = s ? favoriteTarget(s, f.record).word : undefined
            const id = book.ids[f.place.index]
            return (
              id && (
                <li key={f.id}>
                  <Row data-testid={ids.reader.findItem} data-id={f.id} onClick={() => onGo(id, word ?? null)}>
                    <small>{f.place.index + 1}</small>
                    <span>
                      <BookText as="b" lang={book.lang}>
                        <InlineText place={f.place} text={f.text} />
                      </BookText>
                      <i>{f.kind === 'word' ? brief(f.meaning) : f.meaning}</i>
                      {f.note && (
                        <em>
                          <Icon name="note" />
                          {f.note}
                        </em>
                      )}
                    </span>
                  </Row>
                  <SaveButton draft={f.record} testId={ids.reader.save} size="medium" label={t('common:action.favorite')} />
                </li>
              )
            )
          })}
        </ul>
        {more && (
          <Button testId={ids.reader.findMore} variant="tonal" onClick={() => setPages((v) => v + 1)} sx={{ width: '100%', mt: 1 }}>
            {t('inBook.more', { shown: rows.length, total: found.length })}
          </Button>
        )}
      </List>
    </Root>
  )
}
