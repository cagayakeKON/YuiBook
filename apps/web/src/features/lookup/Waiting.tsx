import { styled } from '@mui/material/styles'
import { detectLanguage, nativeLanguages } from '@yuibook/languages'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, faceOf, findLocal, getData, historyRef, nativeOf, resolveResult, useNativeLang } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { answering, storedAnswer } from '../../engine/explain/index.ts'
import { fallback } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { BookText, Button, Seal, SkeletonLines } from '../../ui/index.ts'
import { inSettings, troubleOf, useSlow } from '../explain/index.ts'
import { openSettings } from '../settings/index.ts'
import { Actions, HeroCard, Label, lengthStyle, Meaning, OwnPicture, Picture, PictureCard, SentenceCard, Sheet, TwoColumns } from './Cards.tsx'
import { Examples } from './Examples.tsx'
import { lookup, useLookup } from './store.ts'

const Turning = styled('span')({
  display: 'flex',
  animation: 'turn 2.4s cubic-bezier(.4,0,.2,1) infinite',
  '@keyframes turn': { '50%': { transform: 'rotate(180deg) scale(.82)' }, to: { transform: 'rotate(360deg)' } },
})
const Lines = styled(SkeletonLines)({ 'p + &, h1 + &': { margin: '18px 0 12px', maxWidth: '30em' } })

/** 只读本地内容，不进查询栈，也不创建追问或历史记录。 */
export function OtherLanguages({ query, native }: { query: string; native: string }) {
  const { t } = useTranslation('lookup')
  const [entries, setEntries] = useState<{ code: string; label: string; meaning: string; note: string }[]>([])
  const [opened, setOpened] = useState('')
  useEffect(() => {
    let disposed = false
    const state = getData()
    const read = async () => {
      const found = []
      for (const { code, label } of nativeLanguages) {
        if (code === native) continue
        const ref = findLocal(state, query, code)
        const local = ref && resolveResult(state, ref)
        const old = [...state.records.lookups.values()].find((x) => x.query === query && x.explainLang === code)
        const past = old && resolveResult(state, historyRef(state, old))
        const cached = local?.meaning && nativeOf(local) === code ? local : past?.meaning && nativeOf(past) === code ? past : await fallback(() => storedAnswer(query, null, code), null, { area: 'lookup', code: 'storage.answer', level: 'warning' })
        if (cached?.meaning) found.push({ code, label, meaning: cached.meaning, note: cached.note })
        if (disposed) return
      }
      if (!disposed) setEntries(found)
    }
    void read()
    return () => {
      disposed = true
    }
  }, [native, query])
  return (
    <>
      {entries.map((x) => (
        <div key={x.code} style={{ marginBottom: 12 }}>
          <Button testId={ids.lookup.alternative} data-id={x.code} variant="tonal" onClick={() => setOpened(opened === x.code ? '' : x.code)}>
            {t('otherLanguage', { language: x.label })}
          </Button>
          {opened === x.code && (
            <div lang={x.code} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', paddingBlock: 10 }}>
              <p>{x.meaning}</p>
              {x.note && <p>{x.note}</p>}
            </div>
          )}
        </div>
      ))}
    </>
  )
}

/** 正在查和没查到，都用结果的版面 */
export function Waiting({ book }: { book: Book | undefined }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const { query, image, status, error, key, native } = useLookup()
  const preferred = useNativeLang()
  const since = useStore(answering, (all) => (key ? (all[key]?.since ?? null) : null))
  const slow = useSlow(status === 'waiting' ? since : null)
  const failed = status === 'error' && error ? troubleOf(error) : null
  const lang = detectLanguage(query)
  const sentence = !image && lang.looksLikeSentence(query)
  const label = failed ? (
    <Label>{t(failed === 'key' ? 'error.noLocal' : 'error.failed')}</Label>
  ) : (
    <Label>
      {book && (
        <Turning>
          <Seal face={faceOf(book)} size={32} />
        </Turning>
      )}
      {slow ? t('explain:slow') : image ? t('waiting.image') : t('waiting.text')}
    </Label>
  )
  const write = () => editFavoriteDialog.open({ text: query, explainLang: native ?? preferred, kind: sentence ? 'sentence' : 'word', onSaved: (id) => lookup.replace({ type: 'favorite', id }) })
  const section = failed && inSettings(failed)
  const body = failed ? (
    <>
      <Meaning sx={{ maxWidth: '30em' }}>{failed === 'key' ? t('error.notConnected') : t(`explain:trouble.${failed}`)}</Meaning>
      {!image && query && <OtherLanguages key={query} query={query} native={native ?? preferred} />}
      <Actions>
        {section ? (
          <Button testId={ids.explain.settings} variant="accent" size="large" onClick={() => openSettings(section)}>
            {t('explain:goSettings')}
          </Button>
        ) : (
          <Button testId={ids.lookup.retry} variant="accent" size="large" icon="retry" onClick={lookup.retry}>
            {t('error.retry')}
          </Button>
        )}
        {!image && (
          <Button testId={ids.lookup.write} variant="tonal" size="large" icon="plus" onClick={write}>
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
          <Picture data-own="">
            <OwnPicture>
              <img src={image} alt={t('image.yours')} />
            </OwnPicture>
          </Picture>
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
        <Examples first native={native ?? preferred} />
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
