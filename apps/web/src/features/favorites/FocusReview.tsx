import { styled } from '@mui/material/styles'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, nameHere, run, setWordReview } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP } from '../../theme/index.ts'
import { BookText, Button, FullPageDialog, IconButton, Switch } from '../../ui/index.ts'
import { SpeakWord, useWordFacts } from '../word/index.ts'
import { type Choice, progress, type Round, roundSchema, startRound } from './round.ts'

const key = nameHere('yuibook.wordReview')
function follow(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: 'nearest' })
}

function load() {
  try {
    return roundSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null')).data ?? null
  } catch {
    return null
  }
}

const Screen = styled('div')({
  background: role('surface'),
  color: role('on-surface'),
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  padding: `${SAFE_TOP} ${SAFE_RIGHT} ${SAFE_BOTTOM} ${SAFE_LEFT}`,
  '& header,& footer,& section': { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', padding: '6px 12px', flexWrap: 'wrap' },
  '& article': { flex: 1, minHeight: 0, display: 'flex' },
  '& aside': { display: 'none', width: '28%', overflowY: 'auto', padding: 12 },
  '@media(min-width: 900px)': { '& aside': { display: 'block' } },
  '& aside div': { padding: 12, borderRadius: corner.row, overflowWrap: 'anywhere' },
  '& aside [aria-current=true]': { background: role('primary-container'), color: role('on-primary-container') },
  '& main': { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', maxWidth: 840, margin: '0 auto' },
  '& section': { justifyContent: 'center', gap: 16 },
  '& footer button': { flex: 1, minHeight: 54, fontSize: '1.1rem' },
  '& .card': { overflowY: 'auto', textAlign: 'center', padding: 'clamp(16px,5vw,64px)', flex: 1, overflowWrap: 'anywhere', background: role('surface-container-low'), borderRadius: corner.row, margin: '4px 12px' },
  '& h2': { fontSize: 'clamp(28px,6vw,52px)', margin: '16px 0' },
  '& .answer': { minHeight: 48, fontSize: '1.2rem', display: 'grid', placeItems: 'center', marginBlock: 12 },
  '& .answer button': { minWidth: '55%', background: role('surface-container-high') },
  '& p': { lineHeight: 1.8, fontSize: '1.12rem' },
})

function Card({ v, s, reveal }: { v: FavoriteView; s: Round; reveal: boolean }) {
  const { t } = useTranslation('favorites')
  const card = useRef<HTMLDivElement>(null)
  const word = { lemma: v.text, reading: v.reading, pos: v.record.pos, type: v.record.type }
  const facts = useWordFacts(v.lang, word)
  const reading = v.reading || facts.reading
  const [said, say] = useState(false)
  const [oldReading, setReading] = useState(s.reading)
  const [oldMeaning, setMeaning] = useState(s.meaning)
  const [seen, show] = useState(false)
  if (oldReading !== s.reading) {
    setReading(s.reading)
    say(false)
  }
  if (oldMeaning !== s.meaning) {
    setMeaning(s.meaning)
    show(false)
  }
  return (
    <div className="card" tabIndex={-1} ref={card} data-testid={ids.favorites.reviewCurrent} aria-live="polite">
      <h2>
        <BookText lang={v.lang}>{v.text}</BookText>
      </h2>
      <SpeakWord testId={ids.favorites.itemSpeak} lang={v.lang} word={word} iconSize={24} />
      {reading && reading !== v.text && (
        <div className="answer">
          {s.reading || said || reveal ? (
            <BookText lang={v.lang}>{reading}</BookText>
          ) : (
            <Button
              testId={ids.favorites.reviewReading}
              onClick={() => {
                card.current?.focus({ preventScroll: true })
                say(true)
              }}
            >
              {t('practice.reading')}
            </Button>
          )}
        </div>
      )}
      <div className="answer">
        {s.meaning || seen || reveal ? (
          v.meaning || t('noMeaning')
        ) : (
          <Button
            testId={ids.favorites.reviewMeaning}
            onClick={() => {
              card.current?.focus({ preventScroll: true })
              show(true)
            }}
          >
            {t('practice.meaning')}
          </Button>
        )}
      </div>
      {v.sentence && (
        <p>
          <BookText lang={v.lang}>{v.sentence}</BookText>
        </p>
      )}
    </div>
  )
}

export function FocusReview({ shown, all }: { shown: FavoriteView[]; all: FavoriteView[] }) {
  const { t } = useTranslation('favorites')
  const [s, set] = useState(load)
  const [open, toggle] = useState(false)
  const [revealed, reveal] = useState('')
  const words = useMemo(() => new Map([...all, ...shown].filter((v) => v.kind === 'word').map((v) => [v.id, v])), [all, shown])
  const marked = useMemo(() => new Set([...words.values()].filter((v) => v.record.review).map((v) => v.id)), [words])
  const scope = useMemo(() => shown.filter((v) => marked.has(v.id)).map((v) => v.id), [shown, marked])
  const { index, left, last, known } = progress(s ?? startRound([]), marked)
  const v = s && words.get(s.queue[index] ?? '')
  function save(next: Round | null) {
    set(next)
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next))
      else localStorage.removeItem(key)
    } catch {
      /* 存储空间不足时仍可完成本轮。 */
    }
  }
  function close() {
    toggle(false)
    if (!left.length) save(null)
  }
  function begin(next: Round) {
    save(next)
    reveal('')
    toggle(true)
  }
  function answer(choice: Choice) {
    if (!s || !v) return
    if (choice === 'known') run(setWordReview({ id: v.id, review: false }))
    reveal('')
    save({ ...s, answers: [...s.answers, { at: index, choice }] })
  }
  function undo() {
    if (!s || !last) return
    const previous = s.queue[last.at]
    if (previous && last.choice === 'known') run(setWordReview({ id: previous, review: true }))
    reveal('')
    save({ ...s, answers: s.answers.slice(0, -1) })
  }
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', paddingInline: 12 }}>
      {s && left.length > 0 && (
        <Button testId={ids.favorites.resumeReview} onClick={() => begin(s)}>
          {t('practice.resume')} · {left.length}
        </Button>
      )}
      <Button testId={ids.favorites.focusReview} disabled={!scope.length} onClick={() => begin(startRound(scope))}>
        {t('practice.start')} · {scope.length}
      </Button>
      {open && s && (
        <FullPageDialog testId={ids.favorites.reviewPage} label={t('practice.start')} onClose={close}>
          <Screen
            tabIndex={-1}
            ref={(node) => {
              if (node && !node.contains(document.activeElement)) node.focus()
            }}
            onKeyDown={(e) => {
              if (!v || !e.currentTarget.contains(e.target as Node) || e.nativeEvent.isComposing || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true],[role=menu]'))) return
              if (![' ', '1', '2'].includes(e.key)) return
              e.preventDefault()
              if (e.repeat) return
              if (e.key === ' ') reveal(v.id)
              else answer(e.key === '1' ? 'again' : 'known')
            }}
          >
            <header>
              <IconButton testId={ids.favorites.reviewClose} icon="back" label={t('practice.close')} onClick={close} />
              <strong>
                {t('practice.round', { round: s.round })} · {v ? index + 1 : s.queue.length} / {s.queue.length}
              </strong>
              <Button testId={ids.favorites.reviewUndo} disabled={!last || !words.has(s.queue[last.at] ?? '')} onClick={undo}>
                {t('practice.undo')}
              </Button>
            </header>
            <progress style={{ width: '100%', accentColor: role('primary') }} aria-label={t('practice.start')} value={v ? index : s.queue.length} max={s.queue.length} />
            <article>
              <aside data-testid={ids.favorites.reviewQueue}>
                {s.queue.map((key, i) => (
                  <div key={key} ref={index === i ? follow : null} aria-current={index === i} style={{ opacity: marked.has(key) ? 1 : 0.55 }}>
                    {i + 1}　{words.get(key)?.text ?? '—'}
                  </div>
                ))}
              </aside>
              <main>
                {v ? (
                  <>
                    <section>
                      {(['reading', 'meaning'] as const).map((k) => (
                        <span key={k}>
                          {t(`display.${k}`)}{' '}
                          <Switch
                            testId={k === 'reading' ? ids.favorites.showReading : ids.favorites.showMeaning}
                            label={t(`display.${k}`)}
                            checked={s[k]}
                            onChange={(value) => {
                              reveal('')
                              save({ ...s, [k]: value })
                            }}
                          />
                        </span>
                      ))}
                    </section>
                    <Card key={v.id} v={v} s={s} reveal={revealed === v.id} />
                    <section>
                      <Button testId={ids.favorites.reviewSkip} onClick={() => answer('skip')}>
                        {t('practice.skip')}
                      </Button>
                    </section>
                    <footer>
                      <Button variant="tonal" testId={ids.favorites.reviewAgain} onClick={() => answer('again')}>
                        {t('practice.again')}
                      </Button>
                      <Button variant="filled" testId={ids.favorites.reviewKnown} onClick={() => answer('known')}>
                        {t('practice.known')}
                      </Button>
                    </footer>
                  </>
                ) : (
                  <div data-testid={ids.favorites.reviewSummary} className="card">
                    <h2>{t('practice.done')}</h2>
                    <p>{t('practice.stats', { known, left: left.length })}</p>
                    {left.length > 0 && (
                      <Button variant="filled" testId={ids.favorites.reviewNext} onClick={() => begin(startRound(left, s))}>
                        {t('practice.next')}
                      </Button>
                    )}
                    <section>
                      <Button testId={ids.favorites.reviewDone} onClick={close}>
                        {t('practice.close')}
                      </Button>
                    </section>
                  </div>
                )}
              </main>
            </article>
          </Screen>
        </FullPageDialog>
      )}
    </div>
  )
}
