import { styled } from '@mui/material/styles'
import { detectLanguage } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { BookText, Button, Seal, SkeletonLines } from '../../ui/index.ts'
import { Actions, HeroCard, Label, lengthStyle, Meaning, Picture, PictureCard, SentenceCard, Sheet, TwoColumns } from './Cards.tsx'
import { Examples } from './Examples.tsx'
import { useErrorText } from './FollowUps.tsx'
import { lookup, useLookup } from './store.ts'

const Turning = styled('span')({
  display: 'flex',
  animation: 'turn 2.4s cubic-bezier(.4,0,.2,1) infinite',
  '@keyframes turn': { '50%': { transform: 'rotate(180deg) scale(.82)' }, to: { transform: 'rotate(360deg)' } },
})
const Lines = styled(SkeletonLines)({ 'p + &, h1 + &': { margin: '18px 0 12px', maxWidth: '30em' } })

/** 正在查和没查到，都用结果的版面 */
export function Waiting({ book }: { book: Book | undefined }) {
  const { t } = useTranslation('lookup')
  const { query, image, status, error } = useLookup()
  const errorText = useErrorText()
  const failed = status === 'error' && error
  const lang = detectLanguage(query)
  const sentence = !image && lang.looksLikeSentence(query)
  const label = failed ? (
    <Label>{t('error.title')}</Label>
  ) : (
    <Label>
      {book && (
        <Turning>
          <Seal face={faceOf(book)} size={32} />
        </Turning>
      )}
      {image ? t('waiting.image') : t('waiting.text')}
    </Label>
  )
  const write = () => editFavoriteDialog.open({ text: query, kind: sentence ? 'sentence' : 'word', onSaved: (id) => lookup.replace({ type: 'favorite', id }) })
  const connected = error !== 'explain.notConnected'
  const body = failed ? (
    <>
      <Meaning sx={{ maxWidth: '30em' }}>{errorText(failed)}</Meaning>
      <Actions>
        {connected && (
          <Button testId={ids.lookup.retry} variant="accent" size="large" icon="loop" onClick={lookup.retry}>
            {t('error.retry')}
          </Button>
        )}
        {!image && (
          <Button testId={ids.lookup.write} variant={connected ? 'tonal' : 'accent'} size="large" icon="plus" onClick={write}>
            {t('error.write')}
          </Button>
        )}
      </Actions>
    </>
  ) : (
    <Lines widths={[62, 38]} />
  )
  const text = (
    <BookText as="h1" lang={lang} data-testid={ids.lookup.query} data-tight={lang.readingAbove ? undefined : ''} style={lengthStyle(lang.width(query))}>
      {query}
    </BookText>
  )
  return (
    <div data-testid={failed ? ids.lookup.error : ids.lookup.waiting} role={failed ? 'alert' : 'status'}>
      {image !== null ? (
        <PictureCard>
          <Picture>{image && <img src={image} alt={t('image.yours')} />}</Picture>
          <div>
            {label}
            {body}
          </div>
        </PictureCard>
      ) : sentence ? (
        <SentenceCard>
          {label}
          {text}
          {body}
        </SentenceCard>
      ) : (
        <HeroCard data-hero="" side="none">
          <div>
            {label}
            {text}
            {body}
          </div>
        </HeroCard>
      )}
      {failed ? (
        <Examples first />
      ) : (
        <TwoColumns
          main={
            <Sheet>
              <Lines widths={[92, 58]} />
              <Lines widths={[80, 44]} />
            </Sheet>
          }
          aside={<Lines widths={[36, 94, 70]} />}
        />
      )}
    </div>
  )
}
