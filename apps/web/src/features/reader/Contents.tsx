import { styled } from '@mui/material/styles'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, type Chapter, joinTitle } from '../../data/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { chaptersOf, importJob } from '../../engine/text/index.ts'
import { useBookProgress, useChapterTitle } from '../../i18n/chapter.ts'
import { ids } from '../../testids.ts'
import { bookFont, corner, lineClamp, role, typeSize } from '../../theme/index.ts'
import { Button, Floating, Pressable, Segmented } from '../../ui/index.ts'
import { ChapterButton } from '../prepare/index.ts'
import { type Pop, reader } from './store.ts'

const Root = styled(Floating)({
  left: 'max(14px,1.4vw)',
  top: 72,
  width: 'min(420px,calc(100vw - 24px))',
  maxHeight: 'min(640px,calc(100dvh - 180px))',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  padding: 10,
  '&[data-tall]': { left: 12, top: 64, maxHeight: 'calc(100dvh - 220px)' },
  '@media (max-height:480px)': { top: 60, maxHeight: 'calc(100dvh - 76px)' },
  '& > ul + ul': { marginTop: 8, paddingTop: 8, borderTop: `1px solid ${role('outline-variant')}` },
})
const Row = styled(Pressable)({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'baseline',
  gap: 12,
  padding: '12px 14px',
  minHeight: 48,
  borderRadius: corner.control,
  '& > b': { flex: 1, fontSize: typeSize.bodyLarge, lineHeight: '26px', fontWeight: 600, ...lineClamp(2) },
  '& > small': { flex: 'none', fontSize: typeSize.caption, lineHeight: '26px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '&[data-kind=front] > b, &[data-kind=back] > b': { fontSize: typeSize.bodySmall, fontWeight: 400, color: role('on-surface-variant') },
  '&[aria-current]': { background: role('primary-container'), color: role('on-primary-container'), '& > b, & > small': { color: 'inherit' } },
})
const Item = styled('li')({ display: 'flex', alignItems: 'center', gap: 2 })
/** 目录和书签两页。只有一章的书没有目录，只有书签 */
const Tabs = styled('div')({ position: 'sticky', top: -10, zIndex: 1, margin: '-10px -10px 6px', padding: '10px 10px 6px', background: 'inherit', '& > .MuiToggleButtonGroup-root': { display: 'flex', '& > .MuiToggleButton-root': { flex: 1 } } })

const Heading = styled('h2')({ padding: '8px 14px 4px', fontSize: typeSize.caption, lineHeight: '22px', fontWeight: 500, color: role('on-surface-variant') })

/** 目录。正文在前，彩页、版权页这些放在最后 */
export function Contents({ book, chapter, progress, tall, marking, bookmarks, children }: { book: Book; chapter: Chapter; progress: number; tall: boolean; marking: boolean; bookmarks: number; children: ReactNode }) {
  const { t } = useTranslation('reader')
  const titleOf = useChapterTitle()
  const progressOf = useBookProgress()
  const box = useRef<HTMLDivElement>(null)
  const several = book.chapters.length > 1
  const marks = marking || !several
  useLayoutEffect(() => {
    const row = box.current?.querySelector<HTMLElement>(marks ? '[aria-current="true"]' : '[aria-current="location"]')
    if (box.current) box.current.scrollTop = row ? row.offsetTop - box.current.clientHeight / 2 : 0
  }, [marks])
  const row = (c: Chapter) => {
    const here = c.id === chapter.id
    const percent = here && c.count ? progress : null
    return (
      <Item key={c.id}>
        <Row
          data-testid={ids.reader.contentsItem}
          data-id={c.id}
          data-kind={c.kind}
          data-state={c.done ? 'ready' : 'waiting'}
          aria-current={here ? 'location' : undefined}
          onClick={() => {
            if (here) reader.quiet()
            else reader.turnTo(c.id, 'start')
          }}
        >
          <b lang={book.lang.code} style={{ fontFamily: bookFont(book.lang) }}>
            {titleOf(c)}
          </b>
          <small>{c.done ? percent !== null && t('percent', { n: percent }) : t('waiting')}</small>
        </Row>
        <ChapterButton book={book} chapter={c} title={titleOf(c)} onOpen={reader.quiet} />
      </Item>
    )
  }
  const body = book.chapters.filter((c) => c.kind === 'body')
  const rest = book.chapters.filter((c) => c.kind !== 'body')
  return (
    <Root ref={box} role="dialog" aria-label={t(marks ? 'bookmark.title' : 'contents')} data-testid={ids.reader.contentsPanel} data-tall={tall ? '' : undefined}>
      {several && (
        <Tabs>
          <Segmented<Pop>
            testId={ids.reader.contentsTab}
            label={t('contentsTabs')}
            value={marks ? 'bookmarks' : 'contents'}
            options={[
              { value: 'contents', label: t('contents') },
              { value: 'bookmarks', label: t('bookmark.title'), ...(bookmarks ? { count: bookmarks } : {}) },
            ]}
            onChange={reader.show}
          />
        </Tabs>
      )}
      <Heading data-testid={ids.reader.chapterProgress} title={book.title}>
        <span lang={book.lang.code} style={{ display: 'block', overflowWrap: 'anywhere', fontFamily: bookFont(book.lang) }}>
          {joinTitle(book.title, book.section, book.author)}
        </span>
        {!several && <>{t('bookmark.title')} · </>}
        {progressOf(book, chapter, progress)}
      </Heading>
      {marks && children}
      {!marks && body.length > 0 && <ul>{body.map(row)}</ul>}
      {!marks && rest.length > 0 && <ul>{rest.map(row)}</ul>}
    </Root>
  )
}

const Wait = styled('div')({
  position: 'absolute',
  inset: '0 var(--panel) 0 0',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  padding: 24,
  textAlign: 'center',
  fontSize: typeSize.bodyLarge,
  color: role('on-surface-variant'),
  '& > b': { fontSize: typeSize.titleSmall, lineHeight: '30px', fontWeight: 600, color: role('on-surface') },
})
/** 翻到的一章还没有分好词。做好以后会自己换成正文 */
export function Preparing({ book, chapter }: { book: Book; chapter: Chapter }) {
  const { t } = useTranslation('reader')
  const titleOf = useChapterTitle()
  const id = importJob(book.id)
  const job = useStore(queue.jobs, (jobs) => jobs[id])
  const stopped = job?.state === 'failed' || job?.state === 'paused'
  return (
    <Wait data-testid={ids.reader.preparing} data-state={job?.state === 'failed' ? 'error' : stopped ? 'paused' : 'loading'} role="status">
      <b lang={book.lang.code}>{titleOf(chapter)}</b>
      {t(job?.state === 'failed' ? 'prepareFailed' : stopped ? 'preparePaused' : 'preparing')}
      {job && !stopped && <small>{t('prepared', chaptersOf(job))}</small>}
      {stopped && (
        <Button testId={ids.reader.prepareRetry} variant="tonal" onClick={() => queue.resume(id)}>
          {t(job?.state === 'failed' ? 'retry' : 'resume')}
        </Button>
      )}
    </Wait>
  )
}
