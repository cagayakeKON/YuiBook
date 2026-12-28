import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type Book, bodyOf, excerpt, percentOf, stripLengths, usesRecording } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, lineClamp, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, Popup, Pressable, Strip, useMenu, useSheetDrag } from '../../ui/index.ts'
import { CloudText } from '../cloud/index.ts'
import { bookActions } from './actions.ts'
import { Carousel } from './Carousel.tsx'
import { ImportState } from './ImportState.tsx'
import { usePaperAction } from './spread.ts'
import { setShelf, useShelf } from './store.ts'
import { useBookPreview } from './useBookPreview.ts'

const Reading = styled('section')({
  display: 'flex',
  flexDirection: 'column',
  flex: '1 0 auto',
  minHeight: 0,
})
const Info = styled('div')({
  padding: 'var(--space,12px) var(--edge) calc(2 * var(--space,12px))',
})
const Meta = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 'clamp(6px,2.6cqw,12px)',
  fontSize: typeSize.labelSmall,
  lineHeight: '22px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  '& b': { fontSize: typeSize.captionSmall, color: role('on-surface'), maxWidth: '30%', ...ellipsis },
  '& em': { fontStyle: 'normal', fontWeight: 600, color: role('primary') },
  '& [data-strip]': { flex: '1 1 38px', minWidth: 0, overflow: 'clip visible' },
  '& [data-strip] > div': { '--tall': '4px', '--low': '4px', gap: '1px' },
  '& [data-strip] i[data-mark]::after': { width: 3, height: 3, top: -5 },
})
const Passage = styled(Pressable)({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  height: 'calc(3.3 * var(--type))',
  marginTop: 'var(--space,12px)',
  fontSize: 'var(--type)',
  lineHeight: 1.65,
  backgroundImage: 'none',
  borderRadius: corner.joint,
  '& > span': { ...lineClamp(2), overflowWrap: 'anywhere', lineBreak: 'strict', fontWeight: 500, textWrap: 'pretty' },
})
const Meaning = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  height: 'var(--row,44px)',
  marginBottom: 'var(--space,12px)',
  color: role('on-surface-variant'),
  '& button': { display: 'flex', alignItems: 'center', height: 44, fontSize: typeSize.captionSmall, backgroundImage: 'none' },
  '& .switch': { marginLeft: -12, width: 44, justifyContent: 'center' },
  '& .switch span': { borderRadius: corner.bookSmall, fontSize: typeSize.labelTiny, fontWeight: 600, lineHeight: '20px', textAlign: 'center', minWidth: 20, color: role('primary'), background: role('primary-container') },
  '& [aria-pressed=false] span': { background: 'transparent', outline: `1px solid ${role('outline-variant')}` },
  '& .translation': { flex: 1, minWidth: 0, gap: 6, justifyContent: 'space-between', '& span': ellipsis },
})
const Actions = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto auto',
  alignItems: 'center',
  gap: 'clamp(7px,2.6cqw,12px)',
  '&& > button': { height: 'auto', minHeight: 'var(--action,52px)', padding: '6px 10px', minWidth: 0, borderRadius: corner.action, gap: 7, whiteSpace: 'normal', lineHeight: '18px', fontSize: typeSize.bodySmall, '& svg': { width: 20, height: 20 }, '& .MuiButton-startIcon': { margin: 0 } },
  '&&[data-action=accent] > button:first-of-type': { backgroundColor: `color-mix(in srgb, ${role('primary')} 45%, ${role('on-surface')})`, color: role('paper'), fontWeight: 600 },
  '&& > button:nth-of-type(2)': { fontSize: typeSize.caption, fontVariantNumeric: 'tabular-nums', paddingInline: 'clamp(9px,3.8cqw,18px)', backgroundColor: `color-mix(in srgb, ${role('primary-container')} 60%, ${role('paper')})`, color: role('on-primary-container') },
  '&& > button:last-of-type': { width: 'var(--action,52px)', color: role('on-surface'), backgroundColor: `color-mix(in srgb, ${role('on-surface')} 7%, transparent)`, '& svg': { transform: 'rotate(90deg)' } },
})
const SheetHead = styled('div')({
  display: 'flex',
  alignItems: 'center',
  minHeight: 60,
  gap: 8,
  '& b': { flex: 1, ...ellipsis },
  '&[data-draggable]': {
    position: 'relative',
    flexShrink: 0,
    paddingTop: 12,
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    cursor: 'grab',
    '&::before': { content: '""', position: 'absolute', inset: '9px 0 auto', margin: 'auto', width: 36, height: 4, borderRadius: corner.capsule, background: role('outline-variant') },
  },
})
const SheetText = styled('div')({ overflowY: 'auto', overflowWrap: 'anywhere', paddingBlock: 12, marginBottom: 18, fontSize: typeSize.titleMedium, lineHeight: 1.75, '&[data-draggable]': { overscrollBehaviorY: 'contain' }, '& p': { fontSize: typeSize.body, color: role('on-surface-variant'), marginTop: 18 } })

export function PhoneBook({ books, book }: { books: Book[]; book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const paperAction = usePaperAction()
  const { at, saved, playing, here, many, total, open, play, left, length, progress } = useBookPreview(book)
  const sheet = useMenu()

  const parts = excerpt(book, at).flatMap((p) => p.parts)
  const part = parts.find((s) => s.when === 'here') ?? parts[0]
  const sentence = part && book.sentences[part.index]

  const chapter = (many ? here?.title : book.section) || book.title
  const action = t(at < 0 ? 'start' : 'resume')
  return (
    <Reading data-testid={ids.shelf.openBook} data-id={book.id} data-anchor="open" aria-label={t('reading')}>
      <Carousel books={books} book={book} onOpen={open} />
      <Info>
        <Meta data-testid={ids.shelf.progress}>
          <BookText as="b" lang={book.lang}>
            {chapter}
          </BookText>
          <span>{at < 0 ? t('common:sentenceTotal', { count: total }) : t('position', { n: at + 1, total })}</span>
          <div data-strip="" role="img" aria-label={progress} title={progress}>
            <Strip look="thin" lengths={stripLengths(book)} at={at} marks={new Set(saved)} />
          </div>
          <em>{at < 0 ? t('unread') : at >= bodyOf(book).to - 1 ? t('readAll') : `${percentOf(book, at)}%`}</em>
        </Meta>
        <ImportState bookId={book.id} />
        <CloudText book={book} />
        <Passage data-testid={ids.shelf.text} onClick={sheet.open} aria-haspopup="dialog" disabled={!sentence} title={t('original')}>
          <BookText data-when="here" lang={book.lang}>
            {sentence?.text}
          </BookText>
        </Passage>
        <PreviewMeaning phone book={book} at={at} open={open} chapter={chapter} sheet={sheet} />
        <Actions data-action={paperAction}>
          <Button testId={ids.shelf.read} variant={paperAction} icon="book" onClick={open}>
            {action}
          </Button>
          <Button testId={ids.shelf.play} variant="tonal" icon={playing ? 'pause' : 'headphones'} aria-label={playing ? t('pause') : `${t('play')} ${length}`} onClick={play}>
            {playing ? t('pause') : usesRecording(book) ? left : `≈ ${left}`}
          </Button>
          <IconButton testId={ids.shelf.more} icon="more" label={t('common:action.moreOf', { title: book.title })} aria-haspopup="dialog" onClick={bookActions.onButton(book.id)} />
        </Actions>
      </Info>
    </Reading>
  )
}

export function PreviewMeaning({ book, at, open, chapter, sheet, phone }: { book: Book; at: number; open(): void; chapter: string; sheet: ReturnType<typeof useMenu>; phone?: boolean }) {
  const { t } = useTranslation(['shelf', 'common'])
  const drag = useSheetDrag(sheet.close, 'scroll')
  const show = useShelf((s) => s.translation)
  const parts = excerpt(book, at).flatMap((p) => p.parts)
  const part = parts.find((p) => p.when === 'here') ?? parts[0]
  const sentence = part && book.sentences[part.index]
  const meaning = sentence?.translation
  const paperAction = usePaperAction()
  const action = t(at < 0 ? 'start' : 'resume')
  return (
    <>
      <Meaning>
        {meaning && (
          <Pressable className="switch" data-testid={ids.shelf.translate} aria-pressed={show} aria-label={t(show ? 'hideTranslation' : 'showTranslation')} onClick={() => setShelf({ translation: !show })}>
            <span>{t('translate')}</span>
          </Pressable>
        )}
        {sentence && (
          <Pressable className="translation" data-testid={ids.shelf.translation} aria-haspopup={meaning && !show ? undefined : 'dialog'} onClick={meaning && !show ? () => setShelf({ translation: true }) : sheet.open}>
            <span>{meaning ? (show ? meaning : t('showTranslation')) : t('original')}</span>
            {(!meaning || show) && <Icon name="chevronRight" size={16} />}
          </Pressable>
        )}
      </Meaning>

      <Popup control={sheet} label={t('original')} testId={ids.shelf.excerpt} phoneSheet="content">
        <SheetHead data-testid={phone ? ids.shelf.excerptHandle : undefined} data-draggable={phone} {...(phone && drag)}>
          <BookText as="b" lang={book.lang}>
            {[book.title, chapter !== book.title && chapter].filter(Boolean).join(' · ')}
          </BookText>
          {!phone && <IconButton testId={ids.shelf.excerptClose} label={t('common:action.close')} icon="close" onClick={sheet.close} />}
        </SheetHead>
        <SheetText data-testid={ids.shelf.excerptText} data-draggable={phone} {...(phone && drag)}>
          <BookText lang={book.lang}>{sentence?.text}</BookText>
          {meaning && show && <p>{meaning}</p>}
        </SheetText>
        <Button
          testId={ids.shelf.excerptRead}
          variant={paperAction}
          icon="book"
          size="large"
          onClick={() => {
            sheet.close()
            open()
          }}
        >
          {action}
        </Button>
      </Popup>
    </>
  )
}
