import { styled } from '@mui/material/styles'
import type { BookCover, BookLook } from '@yuibook/shared'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf, run, setCover, useData } from '../../data/index.ts'
import { STOCK_LOOKS } from '../../data/look.ts'
import { originalOf } from '../../data/start.ts'
import { attempt, fallback } from '../../errors.ts'
import { coverImage } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { lineClamp, radius, role, seedFromPixels } from '../../theme/index.ts'
import { type BookFace, Cover, Dialog, Icon, Pressable, toast } from '../../ui/index.ts'
import { changeCover } from './actions.ts'

const Options = styled('div')({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(88px,1fr))', gap: 12, margin: '22px -8px 0', '&:not(:has(> :nth-of-type(3)))': { maxWidth: 360 } })
const Option = styled(Pressable)(({ theme }) => ({
  ...theme.typography.button,
  padding: '8px 8px 10px',
  position: 'relative',
  '& > svg': { position: 'absolute', top: 12, right: 12, padding: 4, width: 26, height: 26, borderRadius: '50%', background: role('primary'), color: role('on-primary') },
  '@media (max-width:389px)': { '&[data-id=image]': { gridColumn: '1/-1', display: 'flex', alignItems: 'center', gap: 12, '& > :first-child': { width: 42, flex: 'none' }, '& > span:last-of-type': { margin: 0 } } },
  borderRadius: radius.field,
  textAlign: 'center',
  '& > span:last-of-type': { display: 'block', marginTop: 10, ...lineClamp(2) },
  '&[aria-pressed=true]': { backgroundColor: role('primary-container'), color: role('on-primary-container') },
}))
const AddImage = styled('div')({ aspectRatio: '2/3', borderRadius: radius.book, display: 'grid', placeItems: 'center', color: role('on-surface-variant'), background: role('surface-container-high') })

function CoverOptions({ book }: { book: Book }) {
  const { t } = useTranslation(['shelf', 'common'])
  const turn = useRef(0)
  const session = changeCover.use((s) => s.session)
  const file = useRef<HTMLInputElement>(null)
  const [original, setOriginal] = useState<BookLook | null>(null)
  useEffect(() => {
    if (book.record.sample) void fallback(() => originalOf(book.id), null, { area: 'shelf', code: 'reader.image', level: 'warning' }).then((r) => setOriginal(r?.look ?? null))
  }, [book.id, book.record.sample])
  const face = faceOf(book)
  const { cover, look } = book.record
  const as = (kind: BookCover['kind'], l: BookLook): BookFace => faceOf({ ...book, record: { look: l, cover: { kind, image: cover.image } } })
  const save = (next: BookCover, l: BookLook) => {
    turn.current++
    const undo = run(setCover({ bookId: book.id, cover: next, look: l }))
    changeCover.close()
    toast(t('cover.done'), { label: t('common:action.undo'), run: undo })
  }
  const upload = async (f: File | undefined) => {
    if (!f) return
    const mine = ++turn.current
    const result = await attempt(() => coverImage(f), { area: 'shelf', level: 'error', code: 'reader.image', message: t('common:message.badImage') })
    if (!result.ok || mine !== turn.current || !changeCover.use.getState().open || changeCover.use.getState().session !== session) return
    const { image, pixels } = result.value
    save({ kind: 'image', image }, { ...look, seed: seedFromPixels(pixels), focus: null })
  }
  const option = (id: BookCover['kind'], label: string, on: boolean, picture: ReactNode, pick: () => void) => (
    <Option data-testid={ids.shelf.coverOption} data-id={id} aria-pressed={on} onClick={pick}>
      {picture}
      <span>{label}</span>
      {on && <Icon name="check" />}
    </Option>
  )
  // 不用画了，颜色也不再跟着画
  const plain: BookLook = { ...(original ?? look), seed: STOCK_LOOKS.pick(book.id).seed }
  return (
    <Options>
      {original && option('art', t('cover.original'), cover.kind === 'art', <Cover face={as('art', original)} />, () => save({ kind: 'art', image: '' }, original))}
      {option('title', t('cover.titleOnly'), cover.kind === 'title', <Cover face={as('title', plain)} />, () => save({ kind: 'title', image: '' }, plain))}
      {option(
        'image',
        cover.kind === 'image' ? t('cover.replace') : t('cover.upload'),
        cover.kind === 'image',
        cover.kind === 'image' ? (
          <Cover face={face} />
        ) : (
          <AddImage>
            <Icon name="image" />
          </AddImage>
        ),
        () => file.current?.click(),
      )}
      <input
        ref={file}
        hidden
        type="file"
        accept="image/*"
        data-testid={ids.shelf.coverFile}
        onChange={(e) => {
          void upload(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </Options>
  )
}

/** 换封面：几个样子摆出来挑 */
export function CoverDialog() {
  const { t } = useTranslation(['shelf', 'common'])
  const { open, value, session } = changeCover.use()
  const book = useData((s) => s.library.book(value))
  if (!book) return null
  return (
    <Dialog testId={ids.shelf.coverDialog} open={open} onClose={changeCover.close} title={t('cover.title')} description={t('cover.text')} closeId={ids.shelf.coverCancel}>
      <CoverOptions key={session} book={book} />
    </Dialog>
  )
}
