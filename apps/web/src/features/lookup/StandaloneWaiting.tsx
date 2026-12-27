import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { detectLanguage } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, faceOf, useNativeLang } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { answering } from '../../engine/explain/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Seal, SkeletonLines } from '../../ui/index.ts'
import { inSettings, troubleOf, useSlow } from '../explain/index.ts'
import { openSettings } from '../settings/index.ts'
import { OwnPicture } from './Cards.tsx'
import { StandaloneExamples } from './StandaloneExamples.tsx'
import { lookup, useLookup } from './store.ts'
import { OtherLanguages } from './Waiting.tsx'

const Sheet = styled('div')({
  background: role('paper'),
  borderRadius: corner.surface,
  '@media (max-width:599.95px)': { '&&': { background: 'transparent', padding: '14px 0', borderRadius: 0 }, '& h1': { fontSize: 'clamp(28px,9.5vw,40px)', lineHeight: 1.3 }, '& p': { fontSize: typeSize.body, lineHeight: 1.65 } },
  padding: '18px 18px 20px',
  '@container lookup-main (min-width: 560px)': { padding: '22px 24px 24px' },
})
const StatusRow = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  fontWeight: 500,
  color: role('on-surface-variant'),
  marginBottom: 10,
})
const Turning = styled('span')({
  display: 'flex',
  animation: 'turn 2.4s cubic-bezier(.4,0,.2,1) infinite',
  '@keyframes turn': { '50%': { transform: 'rotate(180deg) scale(.82)' }, to: { transform: 'rotate(360deg)' } },
})
const QueryHeading = styled('h1')({
  display: 'block',
  fontSize: 'clamp(24px, 5.5cqi, 34px)',
  lineHeight: 1.4,
  fontWeight: 600,
  overflowWrap: 'anywhere',
  color: role('on-surface'),
})
const Message = styled('p')({
  marginTop: 10,
  fontSize: typeSize.bodySmall,
  lineHeight: '24px',
  color: role('on-surface-variant'),
  maxWidth: '42em',
  textWrap: 'pretty',
})
const ActionRow = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  marginTop: 18,
})
const PicPreview = styled('div')({
  marginBottom: 14,
  borderRadius: radius.field,
  overflow: 'hidden',
  background: role('surface-container'),
  display: 'grid',
  placeItems: 'center',
})

/** 独立查询的“正在查”与“未完成”状态：延用素雅纸面卡片，保留重试、手写和只读他语入口 */
export function StandaloneWaiting({ book }: { book: Book | undefined }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { query, image, status, error, key, native } = useLookup()
  const preferred = useNativeLang()
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  const since = useStore(answering, (all) => (key ? (all[key]?.since ?? null) : null))
  const slow = useSlow(status === 'waiting' ? since : null)
  const failed = status === 'error' && error ? troubleOf(error) : null
  const lang = detectLanguage(query)
  const sentence = !image && lang.looksLikeSentence(query)
  const write = () => editFavoriteDialog.open({ text: query, explainLang: native ?? preferred, kind: sentence ? 'sentence' : 'word', onSaved: (id) => lookup.replace({ type: 'favorite', id }) })
  const section = failed && inSettings(failed)
  return (
    <div data-testid={failed ? ids.lookup.error : ids.lookup.waiting} role={failed ? 'alert' : 'status'}>
      <Sheet>
        {image !== null && (
          <PicPreview>
            <OwnPicture>
              <img src={image} alt={t('image.yours')} />
            </OwnPicture>
          </PicPreview>
        )}
        <StatusRow>
          {!failed && book && (
            <Turning>
              <Seal face={faceOf(book)} size={26} />
            </Turning>
          )}
          <span>{failed ? t(failed === 'key' ? 'error.noLocal' : 'error.failed') : slow ? t('explain:slow') : image ? t('waiting.image') : t('waiting.text')}</span>
        </StatusRow>
        {query ? (
          <QueryHeading data-testid={ids.lookup.query}>
            <BookText lang={lang}>{query}</BookText>
          </QueryHeading>
        ) : (
          image !== null && <QueryHeading>{t('image.heading')}</QueryHeading>
        )}
        {failed ? (
          <>
            <Message>{failed === 'key' ? t(phone ? 'phone.notConnected' : 'error.notConnected') : t(`explain:trouble.${failed}`)}</Message>
            {!image && query && (
              <div style={{ marginTop: 12 }}>
                <OtherLanguages key={query} query={query} native={native ?? preferred} />
              </div>
            )}
            <ActionRow>
              {section ? (
                <Button testId={ids.explain.settings} variant="filled" onClick={() => openSettings(section)}>
                  {t('explain:goSettings')}
                </Button>
              ) : (
                <Button testId={ids.lookup.retry} variant="filled" icon="retry" onClick={lookup.retry}>
                  {t('error.retry')}
                </Button>
              )}
              {!image && (
                <Button testId={ids.lookup.write} variant="tonal" icon="plus" onClick={write}>
                  {t('error.write')}
                </Button>
              )}
            </ActionRow>
          </>
        ) : (
          <div style={{ marginTop: 16 }}>
            <SkeletonLines widths={[68, 42]} />
          </div>
        )}
      </Sheet>
      {failed ? (
        !phone && <StandaloneExamples native={native ?? preferred} />
      ) : (
        <Sheet sx={{ mt: 2 }}>
          <SkeletonLines widths={[36, 92, 64]} />
          <div style={{ marginTop: 18 }}>
            <SkeletonLines widths={[30, 82, 54]} />
          </div>
        </Sheet>
      )}
    </div>
  )
}
