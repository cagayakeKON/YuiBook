import { styled } from '@mui/material/styles'
import { type LookupResult, syntaxOf } from '@yuibook/shared'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { freeResult, getData, grammarIn, hasLetters, partRef, pictureSentence, type ResultView, resolveResult } from '../../data/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Dialog, IconButton, Pressable, SkeletonLines } from '../../ui/index.ts'
import { Asking, TroubleButtons } from '../explain/index.ts'
import { clipOf, SpeakButton } from '../player/index.ts'
import { NoteAndTags, SaveButton, useIsSaved } from '../saving/index.ts'
import { SpeakWord } from '../word/index.ts'
import { lookup, useLookup } from './store.ts'
import { useOpenResult } from './useOpenResult.ts'
import { usePicture } from './usePicture.ts'
import type { Whole } from './useWhole.ts'

const rule = '1px solid ' + role('outline-variant')
const Study = styled('section')({
  containerType: 'inline-size',
  fontSize: typeSize.body,
  color: role('on-surface'),
  overflowWrap: 'anywhere',
  '& .body-grid': { display: 'grid', alignItems: 'start', gap: 16, minWidth: 0, gridTemplateColumns: 'minmax(0,1fr)', '@container (min-width: 730px)': { gridTemplateColumns: 'minmax(0, 1fr) minmax(0,1.07fr)', gap: 36 } },
  '& .study-controls': { display: 'flex', gap: 3, alignItems: 'center', minHeight: 44, flexWrap: 'wrap', color: role('primary'), '& span.grow': { flex: 1 } },
  '& .passage': { fontSize: 'clamp(21px, 5.5cqi, 28px)', lineHeight: 1.9, whiteSpace: 'pre-wrap', margin: '10px 0', fontWeight: 500 },
  '& .translation': { margin: '8px 0 10px', fontSize: typeSize.body, lineHeight: 1.8, color: role('on-surface-variant'), whiteSpace: 'pre-line' },
  '& button.translation': { display: 'block', width: '100%', textAlign: 'start', minHeight: 44 },
  '& .intro': { minWidth: 0 },
  '& .sections': { minWidth: 0 },
  '& .tabs': { display: 'flex', gap: 4, borderBottom: rule, justifyContent: 'space-between', marginBottom: 6 },
  '& .tab': {
    position: 'relative',
    minWidth: 44,
    flexShrink: 1,
    minHeight: 48,
    padding: '0 3px',
    fontSize: typeSize.caption,
    color: role('on-surface-variant'),
    whiteSpace: 'normal',
    '& .tab-label': { minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.4 },
    '& small': { marginInlineStart: 4, fontSize: typeSize.labelTiny, fontVariantNumeric: 'tabular-nums' },
    '&[aria-pressed=true]': { fontWeight: 700, color: role('primary'), '&::after': { content: '""', position: 'absolute', left: 2, right: 2, bottom: 0, height: 3, background: 'currentColor', borderRadius: corner.indicator } },
  },
  '& .row': { display: 'flex', alignItems: 'center', gap: 2, paddingBlock: 7, borderBottom: rule, '&:last-child': { borderBottom: 'none' }, '& > button:not(.main), & > span': { flex: 'none' } },
  '& .main': {
    display: 'block',
    textAlign: 'start',
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    lineHeight: 1.6,
    padding: '5px 4px 5px 0',
    '& b': { marginInlineEnd: 8, fontSize: typeSize.bodyLarge, fontWeight: 500 },
    // 音标是一个整体，放不下就一起换到下一行，不留半个音节
    '& small': { display: 'inline-block', color: role('on-surface-variant') },
    '& em': { display: 'block', fontSize: typeSize.caption, fontStyle: 'normal', color: role('on-surface-variant') },
  },
  '& .pieces': { display: 'flex', gap: '12px 6px', alignItems: 'start', flexWrap: 'wrap', margin: '18px 0' },
  '& .piece': { display: 'block', textAlign: 'left', minHeight: 46, minWidth: 44, maxWidth: '100%', borderRadius: corner.chip, padding: '5px 7px', whiteSpace: 'pre-wrap', fontSize: typeSize.bodyLarge, '& small': { display: 'block', marginTop: 4, fontSize: typeSize.captionSmall, color: role('on-surface-variant') } },
  '& .selected, & .piece[aria-pressed=true]': { background: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.bookSmall },
  '& .explanation': { padding: '12px 0', fontSize: typeSize.bodySmall, lineHeight: 1.8, whiteSpace: 'pre-line', '& h3': { fontSize: typeSize.bodySmall, margin: '0 0 6px' }, '& p': { margin: '0 0 10px' } },
  '& .focus': { borderLeft: '3px solid ' + role('primary'), paddingInlineStart: 14, margin: '4px 0 16px' },
  '& .photo': {
    width: '100%',
    background: role('surface-container-low'),
    borderRadius: corner.panel,
    display: 'block',
    overflow: 'hidden',
    position: 'relative',
    '& img': { display: 'block', margin: 'auto', maxWidth: '100%', maxHeight: 'min(38dvh,350px)', objectFit: 'contain' },
    '&[data-loading]': { height: 'min(38dvh,350px)' },
  },
  '& .strip': { fontSize: typeSize.caption, color: role('on-surface-variant'), display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 },
})
type Tab = 'words' | 'sentence' | 'grammar' | 'notes' | 'lines'
const tabs: Tab[] = ['words', 'sentence', 'grammar', 'notes']
const picTabs: Tab[] = ['lines', 'words', 'grammar', 'notes']

export function SourceImage({ image, preview = false }: { image: string; preview?: boolean }) {
  const { t } = useTranslation('lookup')
  const { src, own } = usePicture(image)
  const [large, setLarge] = useState(false)
  if (!src) {
    if (src === null) return <p>{t('image.gone')}</p>
    // 图从本机读出来以前先占住位置，下面的译文不会跳
    return preview ? <div className="photo" data-loading="" /> : null
  }
  const alt = t(own ? 'image.yours' : 'image.notice')
  return (
    <>
      {preview ? (
        <Pressable className="photo" data-testid={ids.lookup.zoom} aria-label={t('image.zoom')} onClick={() => setLarge(true)}>
          <img src={src} alt={alt} />
        </Pressable>
      ) : (
        <Button testId={ids.lookup.sourceImage} edge="start" icon="image" onClick={() => setLarge(true)}>
          {t('learn.source')}
        </Button>
      )}
      <Dialog open={large} testId={ids.lookup.enlarged} size="wide" title={t('image.zoom')} onClose={() => setLarge(false)} closeId={ids.lookup.zoomClose}>
        <img src={src} alt={alt} style={{ width: '100%', height: 'auto' }} />
      </Dialog>
    </>
  )
}

function WordRow({ r, n, active, onSelect }: { r: ResultView; n: number; active: boolean; onSelect(): void }) {
  const { t } = useTranslation('lookup')
  const open = useOpenResult()
  const p = r.parts[n]
  if (!p || p.bare || !hasLetters(p.text)) return null
  const ref = partRef(getData(), r, p)
  const draft = resolveResult(getData(), ref)?.draft
  const reading = p.lemmaReading || p.reading
  return (
    <div>
      <div className="row">
        <Pressable className="main" data-testid={ids.lookup.part} data-id={p.n} aria-expanded={active} onClick={onSelect}>
          <BookText as="b" lang={r.lang}>
            {p.text}
          </BookText>
          {p.reading && p.reading !== p.text && <small>{p.reading}</small>}
          <em>{p.meaning}</em>
        </Pressable>
        <SpeakWord testId={ids.lookup.tokenSpeak} lang={r.lang} word={{ lemma: p.lemma || p.text, reading, pos: p.pos, type: p.type }} />
        {draft && <SaveButton draft={draft} testId={ids.lookup.partSave} label={t('action.favoriteWord')} />}
      </div>
      {active && (
        <div className="explanation" data-testid={ids.lookup.partDetail} data-id={p.n}>
          <div className="focus">
            <BookText lang={r.lang}>{p.lemma}</BookText>
            {reading && reading !== p.lemma ? '  ' + reading : ''}
            <div>{p.note || p.meaning}</div>
          </div>
          <Button testId={ids.lookup.partOpen} icon="ask" onClick={() => open(ref)}>
            {t('action.lookUpWord')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** 图片中的句子只持有图片引用，翻到相邻句时不在返回栈里重复压入整图。 */
function Neighbors({ r }: { r: ResultView }) {
  const { t } = useTranslation('lookup')
  const parent = useLookup((s) => s.pile.at(-1)?.ref)
  if (parent?.type !== 'free' || !r.origin?.image || r.origin.image !== parent.result.image || r.origin.slot !== undefined) return null
  const { index } = r.origin
  const count = parent.result.lines.length
  const move = (by: number) => {
    const result = pictureSentence(parent.result, index + by)
    if (result) lookup.replace({ type: 'free', result })
  }
  return (
    <div className="strip">
      <IconButton icon="chevronLeft" testId={ids.lookup.prevSentence} label={t('learn.prev')} disabled={!index} onClick={() => move(-1)} />
      {index + 1} / {count}
      <IconButton icon="chevronRight" testId={ids.lookup.nextSentence} label={t('learn.next')} disabled={index >= count - 1} onClick={() => move(1)} />
    </div>
  )
}

export function StudyPanel({ r, actions, notes, extra, favorite = false, writing = false }: { r: ResultView; actions?: ReactNode; notes?: ReactNode; extra?: ReactNode; favorite?: boolean; writing?: boolean }) {
  const { t } = useTranslation(['lookup', 'common', 'favorites'])
  const open = useOpenResult()
  const go = useGo()
  const saved = useIsSaved(r.draft)
  const image = r.kind === 'image'
  const syntax = syntaxOf(r.query, r.syntax)
  const [tab, pick] = useState<Tab>(image ? 'lines' : r.parts.length ? 'words' : 'sentence')
  const [active, select] = useState('')
  const [piece, setPiece] = useState(0)
  const [masked, mask] = useState(false)
  const lines = image
    ? r.lines.flatMap((_, i) => {
        const result = pictureSentence(r, i)
        return result ? [{ result, view: freeResult(result, { type: 'free', result }), index: i }] : []
      })
    : []
  const sections = lines.length ? lines.map((l) => l.view) : [r]
  const words = sections.flatMap((view, i) => view.parts.flatMap((p, n) => (!p.bare && hasLetters(p.text) ? [{ view, n, key: i + '-' + n }] : [])))
  const points = sections.flatMap((view, i) => view.grammar.map((g, n) => ({ view, g, key: i + '-' + n })))
  const counts = { lines: lines.length, words: words.length, grammar: points.length, notes: 0, sentence: 0 }
  const toBook = r.place?.book.sentences[r.place.index]
  const current = syntax?.[piece]
  let offset = 0
  const chunks = syntax?.map((p, i) => {
    const start = offset
    offset += p.text.length
    return { ...p, i, start }
  })
  const origin = r.origin?.image
  const selected = words.find((w) => w.key === active)
  const token = selected?.view.parts[selected.n]
  const start = token?.start ?? (token ? r.parts.slice(0, selected?.n).reduce((at, p) => Math.max(at, r.query.indexOf(p.text, at) + p.text.length), 0) : -1)
  const mark = token && start >= 0 ? r.query.indexOf(token.text, start) : -1
  const openLine = (result: LookupResult) => open({ type: 'free', result })
  return (
    <Study>
      <div className="body-grid">
        <div className="intro" data-testid={favorite ? ids.favorites.detailSource : undefined}>
          <div className="study-controls">
            {origin ? (
              <SourceImage image={origin} />
            ) : r.place && toBook ? (
              <Button testId={favorite ? ids.favorites.detailToBook : ids.lookup.toBook} icon="book" edge="start" onClick={() => r.place && go(paths.read(r.place.book.id), { state: { sentenceId: toBook.id } })}>
                {r.place.book.title}
              </Button>
            ) : (
              <small>{t(image ? 'common:kind.image' : 'common:kind.sentence')}</small>
            )}
            <span className="grow" />
            <IconButton testId={ids.lookup.meaningToggle} icon={masked ? 'eyeOff' : 'eye'} label={t(masked ? 'learn.show' : 'learn.hide')} onClick={() => mask(!masked)} />
            <SpeakButton testId={favorite ? ids.favorites.detailPlay : ids.lookup.speak} clip={r.place ? clipOf(r.place.book, r.place.index) : { text: r.query, lang: r.lang }} sentence />
            {actions}
          </div>
          {origin && <Neighbors r={r} />}
          {image && r.image ? (
            <>
              <span hidden data-testid={ids.lookup.query}>
                {r.query}
              </span>
              <SourceImage image={r.image} preview />
            </>
          ) : (
            <BookText as="div" className="passage" data-testid={favorite ? ids.favorites.detailText : ids.lookup.query} lang={r.lang}>
              {tab === 'sentence' && chunks ? (
                chunks.map((p) => (
                  <span className={piece === p.i ? 'selected' : ''} key={p.start}>
                    {p.text}
                  </span>
                ))
              ) : tab === 'words' && token && mark >= 0 ? (
                <>
                  {r.query.slice(0, mark)}
                  <span className="selected">{token.text}</span>
                  {r.query.slice(mark + token.text.length)}
                </>
              ) : (
                r.query
              )}
            </BookText>
          )}
          {favorite && r.meaning ? (
            <Pressable className="translation" data-testid={ids.favorites.detailTranslation} aria-expanded={!masked} onClick={() => mask(!masked)}>
              {masked ? t('learn.show') : r.meaning}
            </Pressable>
          ) : (
            !masked && (
              <div className="translation" data-testid={ids.lookup.meaning}>
                {r.meaning || (!writing && t('noTranslation'))}
              </div>
            )
          )}
          {extra}
        </div>
        {writing ? (
          <SkeletonLines widths={[80, 60, 90]} />
        ) : (
          <div className="sections">
            <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }} className="tabs" aria-label={t('learn.diagram')}>
              {(image ? picTabs : tabs).map((k) => (
                <Pressable className="tab" key={k} data-testid={ids.lookup.studyTab} data-id={k} aria-pressed={tab === k} onClick={() => pick(k)}>
                  <span className="tab-label">
                    {t(`learn.${k}`)}
                    {counts[k] > 0 && <small>{counts[k]}</small>}
                  </span>
                </Pressable>
              ))}
            </fieldset>
            {tab === 'lines' &&
              lines.map(({ result, view, index }) => (
                <div className="row" key={index}>
                  <Pressable className="main" data-testid={ids.lookup.imageOpen} data-id={index} onClick={() => openLine(result)}>
                    <BookText as="b" lang={r.lang}>
                      {result.query}
                    </BookText>
                    {!masked && <em>{result.meaning}</em>}
                  </Pressable>
                  <SpeakButton testId={ids.lookup.line} clip={{ text: result.query, lang: r.lang }} sentence />
                  <SaveButton testId={ids.lookup.imageSave} draft={view.draft} label={t('common:action.favorite')} />
                </div>
              ))}
            {tab === 'words' && words.map(({ view, n, key }) => <WordRow key={key} r={view} n={n} active={active === key} onSelect={() => select(active === key ? '' : key)} />)}
            {tab === 'sentence' && (
              <div data-testid={favorite ? ids.favorites.detailExtra : undefined}>
                {chunks && (
                  <div className="pieces">
                    {chunks.map((p) => (
                      <Pressable className="piece" key={p.start} data-testid={ids.lookup.syntaxPiece} data-id={p.i} aria-pressed={piece === p.i} onClick={() => setPiece(p.i)}>
                        <BookText lang={r.lang}>{p.text}</BookText>
                        <small>{p.role}</small>
                      </Pressable>
                    ))}
                  </div>
                )}
                <div className="explanation" data-testid={ids.lookup.syntaxDetail} aria-live="polite">
                  {current && (
                    <div className="focus">
                      <BookText lang={r.lang}>「{current.text.trim()}」</BookText> {current.detail || current.role}
                      {!current.detail && current.target > 0 && ' → ' + syntax?.[current.target - 1]?.text}
                    </div>
                  )}
                  {r.note && (
                    <>
                      <h3>{t('learn.explain')}</h3>
                      <p>{r.note}</p>
                    </>
                  )}
                  {!current && !r.note && t('learn.empty')}
                </div>
              </div>
            )}
            {tab === 'grammar' &&
              points.map(({ view, g, key }) => (
                <div key={key} className="explanation" data-testid={ids.lookup.grammar}>
                  <div className="study-controls">
                    <BookText as="b" lang={view.lang}>
                      {g.title}
                    </BookText>
                    <span className="grow" />
                    <SaveButton testId={ids.lookup.grammarSave} draft={grammarIn(view, g)} label={t('action.favoriteGrammar')} />
                  </div>
                  <p>{g.meaning}</p>
                  <p>{g.detail}</p>
                  {g.example && <BookText lang={view.lang}>{g.example}</BookText>}
                </div>
              ))}
            {tab === 'notes' &&
              (notes ??
                (saved ? (
                  <NoteAndTags draft={r.draft} />
                ) : (
                  <div className="study-controls">
                    <SaveButton testId={ids.lookup.imageSave} draft={r.draft} label={t('common:action.favorite')} />
                    {t('common:action.favorite')}
                  </div>
                )))}
            {tab !== 'sentence' && tab !== 'notes' && !counts[tab] && <p>{t('learn.empty')}</p>}
          </div>
        )}
      </div>
    </Study>
  )
}

export function StudyFeedback({ whole: { asking, slow, trouble, offer, ask } }: { whole: Whole }) {
  const { t } = useTranslation('explain')
  if (asking) return <Asking slow={slow} />
  if (trouble)
    return (
      <>
        <span data-testid={ids.explain.trouble}>{t(`trouble.${trouble}`)}</span>
        <TroubleButtons trouble={trouble} onRetry={ask} />
      </>
    )
  return offer ? (
    <Button testId={ids.lookup.detail} variant="tonal" icon="spark" onClick={ask}>
      {t('askSentence')}
    </Button>
  ) : null
}
