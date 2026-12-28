import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { cardIn, cardKey, cardOf, cardPrefix, type FavoriteView, getData, markText, nativeOf, needsCard, type ResultView, relatedRef, resolveResult, resultDraft, useData, useSettings, withCard } from '../../data/index.ts'
import { answering, askCard, forgetAnswer } from '../../engine/explain/index.ts'
import { background } from '../../errors.ts'
import { termsOf } from '../../i18n/terms.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Icon, IconButton, Marked, Popup, Pressable, SkeletonLines, type useMenu } from '../../ui/index.ts'
import { TroubleButtons, troubleOf, useConnected } from '../explain/index.ts'
import { FollowUps, type PhoneTextProps, SavedTalks, useAnswerRows, useOpenResult } from '../lookup/index.ts'
import { SpeakButton } from '../player/index.ts'
import { SaveButton } from '../saving/index.ts'
import { openSettings } from '../settings/index.ts'
import { SpeakWord } from '../word/index.ts'
import { RULE } from './look.ts'
import { formReading } from './markedLine.ts'

const Form = styled('div')({
  padding: '4px 0 18px',
  overflowY: 'auto',
  overflowWrap: 'anywhere',
  '& > header': { display: 'flex', alignItems: 'center', gap: 10, minHeight: 52 },
  '& > header > b': { flex: 1, minWidth: 0, fontSize: typeSize.titleSmall, color: role('primary') },
  '& > p': { margin: '8px 0', lineHeight: 1.8, whiteSpace: 'pre-line', fontSize: typeSize.bodySmall },
})
const muted = role('on-surface-variant')
const tone = role('primary')
const Root = styled('section')({
  marginTop: 12,
  borderTop: `1px solid ${RULE}`,
  overflowWrap: 'anywhere',
  '& .gate': {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    justifyContent: 'space-between',
    padding: '14px 0 8px',
    flexWrap: 'wrap',
    '& p': { margin: 0, flex: '1 1 150px', textWrap: 'balance', lineHeight: 1.65, color: muted, fontSize: typeSize.caption },
    '& button': { minHeight: 44, height: 'auto', whiteSpace: 'normal', fontSize: typeSize.caption },
  },
  '& .pending': { padding: '20px 0', display: 'grid', gap: 20 },
  '& .usage': { whiteSpace: 'pre-line', color: muted, fontSize: typeSize.bodySmall, lineHeight: 1.8, margin: '3px 0 12px' },
  '& .choice': {
    display: 'flex',
    gap: 4,
    flexWrap: 'wrap',
    marginBottom: 10,
    '& button': { minHeight: 44, padding: '5px 10px', fontSize: typeSize.body, borderRadius: corner.chip },
    '& button[aria-pressed=true]': { background: role('primary-container'), color: role('on-primary-container'), fontWeight: 650, boxShadow: `inset 0 -2px ${tone}` },
  },
})
const Section = styled('section')({
  padding: '8px 0',
  borderBottom: `1px solid ${RULE}`,
  '& > h2': { margin: 0, fontSize: typeSize.bodyLarge, fontWeight: 650, lineHeight: 1.4 },
  '& > h2 > button': {
    font: 'inherit',
    textAlign: 'left',
    width: '100%',
    borderRadius: corner.joint,
    minHeight: 44,
    display: 'flex',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    '& > small': { ...ellipsis, minWidth: 0, fontSize: typeSize.captionSmall, color: muted, fontWeight: 400, flex: '1 1 0', textAlign: 'right' },
    '& > svg': { color: muted, flex: 'none' },
  },
})
const Line = styled('div')({
  display: 'flex',
  gap: 8,
  alignItems: 'flex-start',
  padding: '6px 0 10px',
  '& + &': { borderTop: `1px dotted ${RULE}`, paddingTop: 12 },
  '& > i': { fontFamily: 'Georgia,serif', fontSize: typeSize.bodyLarge, color: tone, minWidth: 22, marginTop: 2 },
  '& > div': { flex: 1, minWidth: 0 },
  '& strong': { fontSize: typeSize.bodySmall, fontWeight: 550, lineHeight: 1.65 },
  '& q': { display: 'block', quotes: 'none', fontSize: typeSize.subtitle, lineHeight: 1.8, textWrap: 'pretty' },
  '& p': { margin: '3px 0 0', fontSize: typeSize.caption, lineHeight: 1.7, color: muted },
  '& mark': { color: tone, background: `linear-gradient(transparent 63%,color-mix(in srgb,${tone} 15%,transparent) 63%)` },
  '& button': { width: 44, height: 44, '--icon-fg': tone, flex: 'none' },
  '& > :last-child': { marginRight: -8 },
})

type Topic = 'examples' | 'pairs' | 'compare' | 'usage' | 'ask'
export function Group({ topic, title, hint, children, initial = false }: { topic: Topic; title: string; hint?: string | undefined; children: ReactNode; initial?: boolean }) {
  const [open, setOpen] = useState(initial)
  const [visited, setVisited] = useState(initial)
  return (
    <Section>
      <h2>
        <Pressable
          data-testid={ids.favorites.wordGroup}
          data-id={topic}
          aria-expanded={open}
          onClick={(e) => {
            const node = e.currentTarget
            setOpen(!open)
            setVisited(true)
            if (!open)
              requestAnimationFrame(() => {
                const box = node.closest('[data-word-scroll]')
                const section = node.closest('section')
                if (!box || !section) return
                const view = box.getBoundingClientRect()
                const bounds = section.getBoundingClientRect()
                const amount = Math.min(bounds.top - view.top - 10, bounds.bottom - view.bottom + 16)
                if (amount > 0) box.scrollBy({ top: amount })
              })
          }}
        >
          {title}
          {!open && hint && <small>{hint}</small>}
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} />
        </Pressable>
      </h2>
      {topic === 'ask' && visited ? <div hidden={!open}>{children}</div> : open && children}
    </Section>
  )
}

function Example({ lang, word, src, translation, meaning, n, lookup }: { lang: string; word: string; src: string; translation: string; meaning?: string | undefined; n?: number | undefined; lookup?: boolean }) {
  return (
    <Line data-testid={lookup ? ids.lookup.sense : ids.favorites.wordExample}>
      {n && <i>{String(n).padStart(2, '0')}</i>}
      <div>
        {meaning && <strong>{meaning}</strong>}
        <BookText as="q" lang={lang}>
          <Marked parts={markText(src, word)} />
        </BookText>
        {translation && <p>{translation}</p>}
      </div>
      <SpeakButton testId={ids.favorites.detailExtraPlay} clip={{ text: src, lang }} sentence iconSize={18} />
    </Line>
  )
}

function Comparison({ r, searchable = false }: { r: ResultView; searchable?: boolean }) {
  const open = useOpenResult()
  const { t } = useTranslation('favorites')
  const [choice, setChoice] = useState('')
  const other = r.related.find((x) => x.text === choice)
  const first = r.senses.find((s) => s.meaning && s.text && s.text !== r.place?.book.sentences[r.place.index]?.text) ?? r.senses[0]
  const text = other?.text ?? r.query
  const example = other ? other.example : first?.text
  const translation = other ? other.translation : first?.translation
  return (
    <Group
      topic="compare"
      title={t('study.compare')}
      hint={r.related
        .slice(0, 2)
        .map((x) => x.text)
        .join(' · ')}
    >
      <div className="choice">
        {[...new Set([r.query, ...r.related.map((x) => x.text)])].map((w) => (
          <Pressable data-testid={ids.favorites.wordCompare} data-id={w} key={w} aria-pressed={w === text} onClick={() => setChoice(w)}>
            <BookText as="span" lang={r.lang}>
              {w}
            </BookText>
          </Pressable>
        ))}
      </div>
      <div data-testid={ids.favorites.wordContrast} aria-live="polite">
        {example && <Example lang={r.lang} word={text} src={example} translation={translation ?? ''} />}
        <p className="usage">
          {other?.reading && (
            <BookText as="span" lang={r.lang}>
              {other.reading}　
            </BookText>
          )}
          {other ? other.meaning : first?.meaning || r.meaning}
        </p>
        {searchable && other && (
          <Button testId={ids.lookup.related} data-id={other.text} icon="search" onClick={() => open(relatedRef(getData(), r, other))}>
            {other.text}
          </Button>
        )}
      </div>
    </Group>
  )
}

function Pairs({ r }: { r: ResultView }) {
  const { t } = useTranslation('favorites')
  if (!r.collocations?.length) return null
  return (
    <Group topic="pairs" title={t('study.pairs')} hint={r.collocations[0]?.text}>
      {r.collocations.map(({ text, meaning }) => {
        const draft = resultDraft({ lang: r.lang, explainLang: nativeOf(r), query: text, meaning, kind: 'phrase', type: 'phrase', pos: 'X', reading: '', note: '', senses: [], parts: [], related: [], grammar: [], lines: [], followUps: [] })
        return (
          <Line key={text} data-testid={ids.favorites.wordPair} data-id={text}>
            <div>
              <BookText as="q" lang={r.lang}>
                {text}
              </BookText>
              <p>{meaning}</p>
            </div>
            <SpeakButton testId={ids.favorites.detailExtraPlay} clip={{ text, lang: r.lang }} iconSize={18} />
            <SaveButton draft={draft} testId={ids.favorites.wordPairSave} label={t('study.save', { text })} iconSize={18} />
          </Line>
        )
      })}
    </Group>
  )
}

function supplement(r: ResultView) {
  void background(() => askCard(r, 'study'), { area: 'lookup', code: 'lookup.failed', level: 'error' })
}

/** 收藏详情按词和出处挂载。相邻页预览不挂载此组件，查询页传入 study，仍由用户手动补充。 */
export function WordStudy({ v, shown, formMenu, study, children, wide }: { wide?: boolean; v: FavoriteView; shown: FavoriteView; formMenu: ReturnType<typeof useMenu>; study?: PhoneTextProps['study']; children?: ReactNode }) {
  const result = study?.source
  const { t } = useTranslation(['favorites', 'explain', 'common'])
  const library = useData((s) => s.library)
  const records = useData((s) => s.records)
  const r = useMemo(() => result ?? resolveResult({ library, records }, { type: 'favorite', id: v.id }, v.record), [library, records, v.id, v.record, result])
  const connected = useConnected()
  const name = r && cardOf(r)
  const key = name && cardKey(name)
  const ownRows = useAnswerRows(!study && name ? cardPrefix(name) : null)
  const rows = study ? study.rows : ownRows
  const now = useStore(answering, (all) => (key ? all[key] : undefined))
  const auto = useSettings((s) => s.autoWordStudy)
  const [requested, setRequested] = useState(false)
  const stored = rows && name ? cardIn(rows, name)?.result : null
  const card = stored ?? (now?.done ? now.part : null)
  // 等缓存读完再决定。空搭配也是已经补充过，收藏快照和词条缓存都可以复用。
  const enriched = card?.collocations !== undefined || r?.collocations !== undefined
  const shouldAsk = !study && auto && !requested && connected === true && !!name && rows !== null && !now && !enriched && !r?.place?.book.explanationState
  useEffect(() => {
    if (!shouldAsk || !r) return
    setRequested(true)
    supplement(r)
  }, [shouldAsk, r])
  useEffect(
    () => () => {
      if (key) forgetAnswer(key)
    },
    [key],
  )
  if (!r || !name) return null
  const whole = card ? withCard(r, card) : r
  const busy = shouldAsk || (!!now && !now.code && !now.done)
  const trouble = connected && now?.code ? troubleOf(now.code) : null
  const ask = () => {
    if (!connected || busy || rows === null) return
    supplement(r)
  }
  const have = !!card || !needsCard(r)
  const senses = card ? [...whole.senses, ...r.senses.filter((s) => s.meaning && !whole.senses.some((p) => p.text === s.text))] : whole.senses
  const examples = senses.filter((s) => s.text && s.text !== v.sentence && s.text !== shown.sentence)
  const context: ResultView = shown === v ? whole : { ...whole, place: shown.place, here: true, meaning: shown.meaning, note: shown.detail, pos: shown.record.pos }
  const details = [...new Set([whole.formation, card?.note, r.note])].filter((x) => x && x !== v.detail && x !== shown.detail)
  const form = termsOf(shown.lang, v.record.explainLang).form(shown.record)
  const canTalk = connected || (!!result && context.followUps.some((x) => x.answer))
  const surface = (formMenu.place && 'el' in formMenu.place && formMenu.place.el.textContent) || shown.text
  return (
    <Root data-testid={ids.favorites.detailExtra}>
      <Popup phoneSheet="content" control={formMenu} label={t('study.form', { text: surface })} testId={ids.favorites.wordFormSheet}>
        <Form>
          <header>
            <BookText as="b" lang={shown.lang}>
              {surface === shown.text ? shown.text : `${shown.text} → ${surface}`}
            </BookText>
            <SpeakWord testId={ids.favorites.wordFormPlay} lang={shown.lang} word={{ lemma: surface, reading: formReading(shown, surface), pos: shown.record.pos, type: shown.record.type }} iconSize={20} />
            <IconButton testId={ids.favorites.wordFormClose} icon="close" label={t('common:action.close')} onClick={formMenu.close} />
          </header>
          {[...new Set([form, shown.meaning, shown.detail, ...details].filter(Boolean))].map((x) => (
            <p key={x}>{x}</p>
          ))}
          {!!whole.related.length && <Comparison r={whole} />}
        </Form>
      </Popup>
      {!wide && examples.length > 0 && (
        <Group topic="examples" title={examples.some((s) => s.meaning) ? t('study.senses') : t('extra.examples')} initial>
          {examples.map((s, i) => (
            <Example lookup={!!result} key={s.meaning + s.text} lang={whole.lang} word={whole.query} src={s.text} translation={s.translation} meaning={s.meaning} n={examples.length > 1 ? i + 1 : undefined} />
          ))}
        </Group>
      )}
      <Pairs r={whole} />
      {!wide && !!whole.related.length && <Comparison r={whole} searchable={!!result} />}
      {(details.length > 0 || form) && (
        <Group topic="usage" title={t('study.usage')} hint={form}>
          {form && <p className="usage">{form}</p>}
          {details.map((x) => (
            <p className="usage" key={x}>
              {x}
            </p>
          ))}
        </Group>
      )}
      {children}
      {connected === false ? (
        <>
          {!wide && !canTalk && <SavedTalks r={context} />}
          <div className="gate" data-testid={ids.favorites.wordSetup}>
            <p>{t(enriched ? 'study.resume' : 'study.missing')}</p>
            <Button testId={ids.favorites.wordSetupOpen} icon="key" variant="tonal" onClick={() => openSettings('keys')}>
              {t('study.setup')}
            </Button>
          </div>
        </>
      ) : busy ? (
        <div className="pending" data-testid={ids.favorites.wordSkeleton} aria-busy="true" role="status" aria-label={t('study.loading')}>
          <SkeletonLines widths={[32, 85, 67]} />
          <SkeletonLines widths={[46, 93, 59]} />
        </div>
      ) : trouble ? (
        <div className="gate" data-testid={ids.favorites.wordTrouble} role="alert">
          <p>{t(`explain:trouble.${trouble}`)}</p>
          <TroubleButtons trouble={trouble} onRetry={ask} />
        </div>
      ) : (
        connected &&
        rows &&
        !enriched && (
          <div className="gate">
            <Button variant="tonal" testId={ids.favorites.wordLoad} icon="spark" onClick={ask}>
              {have ? t('study.complete') : t('study.load')}
            </Button>
          </div>
        )
      )}
      {!wide && canTalk && (
        <Group topic="ask" title={t('study.ask')} initial={!!result}>
          <FollowUps inline r={context} />
        </Group>
      )}
    </Root>
  )
}
